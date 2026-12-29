const DELIVERY_FEE = 490;
const SALE_CODE = 'SALE';
const SALE_PERCENT = 20;
const MAX_LINES = 100;
const MAX_QUANTITY = 1000;

export async function catalog(database) {
  const { rows: products } = await database.query(`
    SELECT p.sku, p.name, p.section, p.type, p.description, p.price, p.old_price AS "oldPrice", p.image, p.galleries,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('sku', v.sku, 'color', v.color, 'size', v.size, 'stock', v.stock) ORDER BY v.position)
        FROM variants v WHERE v.product_sku = p.sku AND v.active
      ), '[]'::jsonb) AS variants
    FROM products p WHERE NOT p.archived ORDER BY p.position
  `);
  const { rows: groups } = await database.query(`
    SELECT c.collection, array_agg(c.product_sku ORDER BY c.position) AS skus
    FROM collection_products c JOIN products p ON p.sku = c.product_sku
    WHERE NOT p.archived GROUP BY c.collection
  `);
  const collections = Object.fromEntries(groups.map(({ collection, skus }) => [collection, skus]));

  return { products, collections };
}

export function parseQuote(body) {
  if (!Array.isArray(body?.items) || body.items.length > MAX_LINES) return null;
  if (typeof body.promo !== 'string' || body.promo.length > 32) return null;

  const quantities = new Map();
  for (const item of body.items) {
    if (typeof item?.sku !== 'string' || !/^[A-Z0-9-]{1,48}$/.test(item.sku)) return null;
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > MAX_QUANTITY) return null;
    if (quantities.has(item.sku)) return null;
    quantities.set(item.sku, item.quantity);
  }

  return { quantities, promo: body.promo.trim().toUpperCase() };
}

export async function quote(database, { quantities, promo }, { lock = false } = {}) {
  if (promo && promo !== SALE_CODE) return { status: 422, body: { code: 'INVALID_PROMO' } };

  const { rows } = await database.query(`
    SELECT v.sku, v.stock, v.size, v.color, p.price, p.name
    FROM variants v JOIN products p ON p.sku = v.product_sku
    WHERE v.sku = ANY($1::text[]) AND v.active AND NOT p.archived
    ORDER BY v.sku
    ${lock ? 'FOR UPDATE OF v FOR SHARE OF p' : ''}
  `, [[...quantities.keys()]]);
  const records = new Map(rows.map((row) => [row.sku, row]));

  const issues = [];
  const items = [];
  for (const [sku, quantity] of quantities) {
    const variant = records.get(sku);
    if (!variant || variant.stock < quantity) {
      issues.push({ sku, available: variant?.stock ?? 0 });
      continue;
    }
    items.push({
      sku, quantity, name: variant.name, size: variant.size, color: variant.color,
      unitPrice: variant.price, lineTotal: variant.price * quantity,
    });
  }
  if (issues.length) return { status: 409, body: { code: 'STOCK_CHANGED', issues } };

  const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0);
  const discountPercent = promo && items.length ? SALE_PERCENT : 0;
  const discount = Math.round(subtotal * discountPercent / 100);
  const delivery = items.length ? DELIVERY_FEE : 0;
  return {
    status: 200,
    body: { items, subtotal, discount, discountPercent, delivery, total: subtotal - discount + delivery },
  };
}
