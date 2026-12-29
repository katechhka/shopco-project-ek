const topics = new Set(['order', 'delivery', 'return', 'product', 'other']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function clean(value, maxLength) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text.length <= maxLength && !text.includes('\u0000') ? text : null;
}

export async function saveContact(database, body) {
  const key = body?.key;
  const name = clean(body?.name, 100);
  const email = clean(body?.email, 254);
  const topic = clean(body?.topic, 20);
  const orderNumber = clean(body?.orderNumber, 40);
  const message = clean(body?.message, 2000);
  if (typeof key !== 'string' || !uuid.test(key) || !name || !email ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) || !topics.has(topic) ||
    orderNumber === null || !message) {
    return { status: 400, body: { code: 'INVALID_CONTACT' } };
  }

  const { rows } = await database.query(`
    INSERT INTO contact_requests (id, customer_name, email, topic, order_number, message)
    VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (id) DO NOTHING
    RETURNING id
  `, [key, name, email, topic, orderNumber || null, message]);
  if (rows.length) return { status: 201, body: { reference: rows[0].id } };

  const { rows: [existing] } = await database.query(`
    SELECT id FROM contact_requests
    WHERE id = $1 AND customer_name = $2 AND email = $3 AND topic = $4
      AND order_number IS NOT DISTINCT FROM $5 AND message = $6
  `, [key, name, email, topic, orderNumber || null, message]);
  return existing
    ? { status: 200, body: { reference: existing.id } }
    : { status: 409, body: { code: 'CONTACT_KEY_USED' } };
}
