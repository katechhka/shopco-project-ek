import { createHash } from 'node:crypto';
import { parseQuote, quote } from './catalog.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const lengths = { name: 100, email: 254, phone: 32, city: 100, address: 240, postalCode: 12 };

function receipt(order) {
  return {
    number: `SC-${String(order.id).padStart(6, '0')}`,
    total: Number(order.total),
    paymentMethod: 'on_delivery',
  };
}

export async function recoverOrder(database, key) {
  if (!uuid.test(key ?? '')) return null;
  return database.transaction(async (transaction) => {
    await transaction.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key.toLowerCase()]);
    const { rows: [order] } = await transaction.query('SELECT id, total FROM orders WHERE checkout_key = $1', [key]);
    return order ? receipt(order) : null;
  });
}

export function parseOrder(body, key) {
  const cart = parseQuote(body);
  if (!uuid.test(key ?? '') || !cart?.quantities.size || !Number.isSafeInteger(body.expectedTotal) || body.expectedTotal <= 0) {
    return { error: { code: 'INVALID_ORDER' } };
  }

  const fields = [];
  const customer = {};
  for (const [field, length] of Object.entries(lengths)) {
    const value = body.customer?.[field];
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed || trimmed.length > length || /[\u0000-\u001f\u007f]/u.test(trimmed)) {
      fields.push(field);
    } else {
      customer[field] = trimmed;
    }
  }
  if (customer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(customer.email)) fields.push('email');
  if (customer.phone && (!/^\+?[\d ().-]+$/.test(customer.phone) || !/^\d{7,15}$/.test(customer.phone.replace(/\D/g, '')))) {
    fields.push('phone');
  }
  if (customer.postalCode && !/^[\p{L}\d][\p{L}\d -]{1,11}$/u.test(customer.postalCode)) fields.push('postalCode');
  if (fields.length) return { error: { code: 'INVALID_CUSTOMER', fields } };

  const { expectedTotal } = body;
  const hash = createHash('sha256').update(JSON.stringify({
    items: [...cart.quantities].sort(([a], [b]) => a.localeCompare(b)),
    promo: cart.promo,
    expectedTotal,
    customer,
  })).digest('hex');
  return { key: key.toLowerCase(), hash, cart, customer, expectedTotal };
}

export function placeOrder(database, { key, hash, cart, customer, expectedTotal }) {
  return database.transaction(async (transaction) => {
    await transaction.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key]);
    const { rows: [existing] } = await transaction.query(
      'SELECT id, total, request_hash FROM orders WHERE checkout_key = $1', [key],
    );
    if (existing) {
      return existing.request_hash === hash
        ? { status: 200, body: receipt(existing) }
        : { status: 409, body: { code: 'CHECKOUT_KEY_USED' } };
    }

    const result = await quote(transaction, cart, { lock: true });
    if (result.status !== 200) return result;
    const summary = result.body;
    if (summary.total !== expectedTotal) {
      return { status: 409, body: { code: 'TOTAL_CHANGED', summary } };
    }

    const { rows: [order] } = await transaction.query(`
      INSERT INTO orders (
        checkout_key, request_hash, customer_name, email, phone, city, address, postal_code,
        promo, subtotal, discount, delivery, total
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING id, total
    `, [
      key, hash, customer.name, customer.email, customer.phone, customer.city, customer.address,
      customer.postalCode, cart.promo || null, summary.subtotal, summary.discount, summary.delivery, summary.total,
    ]);
    for (const item of summary.items) {
      await transaction.query(`
        INSERT INTO order_items (order_id, sku, product_name, size, color, quantity, unit_price)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [order.id, item.sku, item.name, item.size, item.color, item.quantity, item.unitPrice]);
      await transaction.query('UPDATE variants SET stock = stock - $1 WHERE sku = $2', [item.quantity, item.sku]);
    }
    return { status: 201, body: receipt(order) };
  });
}
