import { normalizeEmail } from './admin-auth.js';

export async function subscribe(database, body) {
  const email = normalizeEmail(body?.email);
  if (!email || /[\u0000-\u001f\u007f]/u.test(email)) {
    return { status: 400, body: { code: 'INVALID_EMAIL' } };
  }

  await database.query(
    'INSERT INTO newsletter_subscribers (email) VALUES ($1) ON CONFLICT (email) DO NOTHING',
    [email],
  );
  // Both new and existing subscriptions receive the same public response.
  return { status: 200, body: { subscribed: true } };
}
