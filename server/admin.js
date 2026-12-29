import express from 'express';
import { adminAuth } from './admin-auth.js';
import { saveManagedProduct } from './product-management.js';

const transitions = {
  placed: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

const pageSize = 20;
const sections = ['casual', 'formal', 'party', 'gym'];
const types = ['t-shirt', 'polo', 'jeans', 'shirt', 'shorts', 'blazer'];
const skuPattern = /^[A-Z0-9-]{1,48}$/;

function orderNumber(id) {
  return `SC-${String(id).padStart(6, '0')}`;
}

function error(response, status, code) {
  return response.status(status).json({ code });
}

async function listOrders(database, request, response) {
  const { status = '', page = '1' } = request.query;
  if (typeof status !== 'string' || (status && !Object.hasOwn(transitions, status)) ||
      typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) {
    return error(response, 400, 'INVALID_FILTER');
  }
  const current = Number(page);
  const { rows } = await database.query(`
    SELECT id, created_at AS "createdAt", status, customer_name AS "customerName", total::float8 AS total
    FROM orders
    WHERE $1 = '' OR status = $1
    ORDER BY id DESC
    LIMIT $2 OFFSET $3
  `, [status, pageSize + 1, (current - 1) * pageSize]);
  response.json({
    orders: rows.slice(0, pageSize).map((row) => ({ ...row, number: orderNumber(row.id) })),
    page: current,
    hasNext: rows.length > pageSize,
  });
}

async function orderDetail(database, id) {
  const { rows: [order] } = await database.query(`
    SELECT id, created_at AS "createdAt", status, customer_name AS "customerName", email, phone,
      city, address, postal_code AS "postalCode", payment_method AS "paymentMethod", promo,
      subtotal::float8 AS subtotal, discount::float8 AS discount, delivery::float8 AS delivery, total::float8 AS total
    FROM orders WHERE id = $1
  `, [id]);
  if (!order) return null;
  const { rows: items } = await database.query(`
    SELECT sku, product_name AS name, size, color, quantity, unit_price AS "unitPrice"
    FROM order_items WHERE order_id = $1 ORDER BY sku
  `, [id]);
  return { ...order, number: orderNumber(id), items, allowedStatuses: transitions[order.status] };
}

async function changeStatus(database, id, { status, previous }) {
  if (typeof status !== 'string' || typeof previous !== 'string' ||
      !Object.hasOwn(transitions, status) || !Object.hasOwn(transitions, previous)) {
    return { status: 400, code: 'INVALID_STATUS' };
  }
  return database.transaction(async (transaction) => {
    const { rows: [order] } = await transaction.query('SELECT status FROM orders WHERE id = $1 FOR UPDATE', [id]);
    if (!order) return { status: 404, code: 'ORDER_NOT_FOUND' };
    if (order.status === status) return { status: 200 };
    if (order.status !== previous || !transitions[order.status].includes(status)) {
      return { status: 409, code: 'STATUS_CHANGED' };
    }
    if (status === 'cancelled') {
      const { rows: items } = await transaction.query(`
        SELECT v.sku, i.quantity FROM order_items i JOIN variants v ON v.sku = i.sku
        WHERE i.order_id = $1 ORDER BY v.sku FOR UPDATE OF v
      `, [id]);
      for (const { sku, quantity } of items) {
        await transaction.query('UPDATE variants SET stock = stock + $1 WHERE sku = $2', [quantity, sku]);
      }
    }
    await transaction.query('UPDATE orders SET status = $1 WHERE id = $2', [status, id]);
    return { status: 200 };
  });
}

async function productDetail(database, sku) {
  const { rows: [product] } = await database.query(`
    SELECT sku, name, description, section, type, price, old_price AS "oldPrice", revision, image, galleries
    FROM products WHERE sku = $1 AND NOT archived
  `, [sku]);
  if (!product) return null;
  const { rows: variants } = await database.query(
    'SELECT sku, size, color, stock FROM variants WHERE product_sku = $1 AND active ORDER BY position', [sku],
  );
  return { ...product, variants };
}

const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

function parseProduct(body) {
  if (!body) return null;
  const { revision, section, type, price, oldPrice } = body;
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (!name || name.length > 150 || /[\u0000-\u001f\u007f]/u.test(name) ||
      !description || description.length > 2000 || description.includes('\u0000') ||
      !sections.includes(section) || !types.includes(type) || !integer(revision, 0, 2147483646) ||
      !integer(price, 1, 2147483647) || (oldPrice !== null && !integer(oldPrice, price + 1, 2147483647))) return null;
  return { name, description, section, type, price, oldPrice, revision };
}

function parseStock(body) {
  const items = body?.variants;
  if (!Array.isArray(items) || !items.length || items.length > 100) return null;
  const changes = new Map();
  for (const item of items) {
    if (typeof item?.sku !== 'string' || !skuPattern.test(item.sku) || changes.has(item.sku) ||
        !integer(item.previous, 0, 2147483647) || !integer(item.stock, 0, 1000000)) return null;
    changes.set(item.sku, item);
  }
  return changes;
}

function updateStock(database, sku, changes) {
  return database.transaction(async (transaction) => {
    const { rows } = await transaction.query(`
      SELECT v.sku, v.stock FROM variants v JOIN products p ON p.sku = v.product_sku
      WHERE v.product_sku = $1 AND v.active AND NOT p.archived AND v.sku = ANY($2::text[])
      ORDER BY v.sku FOR UPDATE OF v
    `, [sku, [...changes.keys()]]);
    if (rows.length !== changes.size) return { status: 400, code: 'INVALID_STOCK' };
    if (rows.some((row) => row.stock !== changes.get(row.sku).previous)) {
      return { status: 409, code: 'STOCK_CHANGED' };
    }
    for (const row of rows) {
      await transaction.query('UPDATE variants SET stock = $1 WHERE sku = $2', [changes.get(row.sku).stock, row.sku]);
    }
    return { status: 200 };
  });
}

export function adminRoutes(database) {
  const router = express.Router();
  const auth = adminAuth(database);
  const json = express.json({ limit: '16kb' });
  router.use(auth.allowRequest);
  router.post('/session', json, auth.signIn);
  router.use(auth.requireAdmin);
  router.get('/session', (request, response) => response.json(request.admin));
  router.delete('/session', auth.signOut);

  router.get('/orders', (request, response) => listOrders(database, request, response));
  router.param('id', (request, response, next, id) => {
    if (!/^[1-9]\d{0,17}$/.test(id)) return error(response, 404, 'ORDER_NOT_FOUND');
    next();
  });
  router.get('/orders/:id', async (request, response) => {
    const detail = await orderDetail(database, request.params.id);
    if (!detail) return error(response, 404, 'ORDER_NOT_FOUND');
    response.json(detail);
  });
  router.patch('/orders/:id/status', json, async (request, response) => {
    const result = await changeStatus(database, request.params.id, request.body ?? {});
    if (result.code) return error(response, result.status, result.code);
    response.json(await orderDetail(database, request.params.id));
  });

  router.get('/products', async (request, response) => {
    const { rows } = await database.query(`
      SELECT p.sku, p.name, p.section, p.price,
        (SELECT coalesce(sum(v.stock), 0)::float8 FROM variants v WHERE v.product_sku = p.sku AND v.active) AS stock
      FROM products p WHERE NOT p.archived ORDER BY p.position
    `);
    response.json({ products: rows });
  });
  const productJson = express.json({ limit: '40mb' });
  router.post('/products', productJson, async (request, response) => {
    const product = parseProduct({ ...request.body, revision: 0 });
    if (!product) return error(response, 400, 'INVALID_PRODUCT');
    const result = await saveManagedProduct(database, null, product, request.body);
    if (result.code) return error(response, result.status, result.code);
    response.status(result.status).json(await productDetail(database, result.sku));
  });
  router.param('sku', (request, response, next, sku) => {
    if (!skuPattern.test(sku)) return error(response, 404, 'PRODUCT_NOT_FOUND');
    next();
  });
  router.get('/products/:sku', async (request, response) => {
    const product = await productDetail(database, request.params.sku);
    if (!product) return error(response, 404, 'PRODUCT_NOT_FOUND');
    response.json(product);
  });
  router.put('/products/:sku', productJson, async (request, response) => {
    const product = parseProduct(request.body);
    if (!product) return error(response, 400, 'INVALID_PRODUCT');
    const result = await saveManagedProduct(database, request.params.sku, product, request.body);
    if (result.code) return error(response, result.status, result.code);
    response.json(await productDetail(database, result.sku));
  });
  router.delete('/products/:sku', json, async (request, response) => {
    const { revision } = request.body ?? {};
    if (!integer(revision, 0, 2147483646)) return error(response, 400, 'INVALID_PRODUCT');
    const { rows } = await database.query(`
      UPDATE products SET archived = true, revision = revision + 1
      WHERE sku = $1 AND revision = $2 AND NOT archived RETURNING sku
    `, [request.params.sku, revision]);
    if (!rows.length) return error(response, 409, 'PRODUCT_CHANGED');
    response.sendStatus(204);
  });
  router.patch('/products/:sku', json, async (request, response) => {
    const product = parseProduct(request.body);
    if (!product) return error(response, 400, 'INVALID_PRODUCT');
    const { rows } = await database.query(`
      UPDATE products SET name = $1, description = $2, section = $3, type = $4, price = $5,
        old_price = $6, revision = revision + 1 WHERE sku = $7 AND revision = $8 AND NOT archived RETURNING sku
    `, [product.name, product.description, product.section, product.type, product.price, product.oldPrice, request.params.sku, product.revision]);
    if (!rows.length) return error(response, 409, 'PRODUCT_CHANGED');
    response.json(await productDetail(database, request.params.sku));
  });
  router.patch('/products/:sku/stock', json, async (request, response) => {
    const changes = parseStock(request.body);
    if (!changes) return error(response, 400, 'INVALID_STOCK');
    const result = await updateStock(database, request.params.sku, changes);
    if (result.code) return error(response, result.status, result.code);
    response.json(await productDetail(database, request.params.sku));
  });
  router.get('/contacts', async (request, response) => {
    const page = request.query.page ?? '1';
    if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) return error(response, 400, 'INVALID_FILTER');
    const current = Number(page);
    const { rows } = await database.query(`
      SELECT id, customer_name AS "customerName", email, topic, created_at AS "createdAt"
      FROM contact_requests ORDER BY created_at DESC, id DESC LIMIT $1 OFFSET $2
    `, [pageSize + 1, (current - 1) * pageSize]);
    response.json({ contacts: rows.slice(0, pageSize), page: current, hasNext: rows.length > pageSize });
  });
  router.get('/contacts/:contactId', async (request, response) => {
    const { contactId } = request.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(contactId)) {
      return error(response, 404, 'CONTACT_NOT_FOUND');
    }
    const { rows: [contact] } = await database.query(`
      SELECT id, customer_name AS "customerName", email, topic, order_number AS "orderNumber",
        message, created_at AS "createdAt" FROM contact_requests WHERE id = $1
    `, [contactId]);
    if (!contact) return error(response, 404, 'CONTACT_NOT_FOUND');
    response.json(contact);
  });
  router.get('/subscribers', async (request, response) => {
    const page = request.query.page ?? '1';
    if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) return error(response, 400, 'INVALID_FILTER');
    const current = Number(page);
    const { rows } = await database.query(`
      SELECT email, subscribed_at AS "subscribedAt"
      FROM newsletter_subscribers ORDER BY subscribed_at DESC, email LIMIT $1 OFFSET $2
    `, [pageSize + 1, (current - 1) * pageSize]);
    response.json({ subscribers: rows.slice(0, pageSize), page: current, hasNext: rows.length > pageSize });
  });
  return router;
}
