import { getConnectionString } from '@netlify/database';
import { openPostgres } from '../../server/postgres.js';
import { hashPassword, normalizeEmail } from '../../server/admin-auth.js';

let database;

const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
};

function page(content, status = 200) {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>SHOP.CO administrator setup</title><style>
      body{font:16px system-ui,sans-serif;background:#f0f0f0;color:#111;margin:0;padding:24px}
      main{max-width:460px;margin:48px auto;background:white;padding:28px;border-radius:20px}
      h1{font-size:28px;margin-top:0}label{display:grid;gap:8px;margin-top:16px}
      input{font:inherit;padding:12px;border:1px solid #aaa;border-radius:10px;min-width:0}
      button{background:#111;color:white;border:0;border-radius:40px;padding:13px 24px;font:inherit;margin-top:20px}
      a{color:#111}
    </style><main>${content}</main></html>`, { status, headers });
}

const form = `<h1>Administrator setup</h1>
  <p>Create the first store administrator while the site is protected by Netlify team login.</p>
  <form method="post">
    <label>Email<input name="email" type="email" required maxlength="254" autocomplete="username"></label>
    <label>Password<input name="password" type="password" required minlength="12" maxlength="256" autocomplete="new-password"></label>
    <button type="submit">Create administrator</button>
  </form>`;

export default async function setupAdmin(request, context) {
  // Netlify supplies an authenticated user only for team-login-protected projects.
  if (!context.user?.id) return page('<h1>Access denied</h1><p>Netlify team authentication is required.</p>', 403);
  if (!['GET', 'POST'].includes(request.method)) return page('<h1>Method not allowed</h1>', 405);
  try {
    database ??= openPostgres(process.env.NETLIFY_DB_URL || getConnectionString());
    const { rows: [existing] } = await database.query('SELECT id FROM administrators LIMIT 1');
    if (existing) return page('<h1>Setup complete</h1><p>An administrator already exists.</p><a href="/admin/">Open admin</a>');
    if (request.method === 'GET') return page(form);
    if (request.headers.get('Origin') !== new URL(request.url).origin) {
      return page('<h1>Access denied</h1>', 403);
    }
    if (!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) {
      return page('<h1>Invalid form</h1>', 400);
    }
    const body = await request.formData();
    const email = normalizeEmail(body.get('email'));
    const password = body.get('password');
    if (!email || typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 256) {
      return page('<p>Please enter a valid email and a password of at least 12 characters.</p>' + form, 400);
    }
    const passwordHash = await hashPassword(password);
    await database.transaction(async (transaction) => {
      await transaction.query('SELECT pg_advisory_xact_lock(412912)');
      const { rows } = await transaction.query('SELECT id FROM administrators LIMIT 1');
      if (!rows.length) {
        await transaction.query('INSERT INTO administrators (email, password_hash) VALUES ($1, $2)', [email, passwordHash]);
      }
    });
    return page('<h1>Setup complete</h1><p>The administrator account is ready.</p><a href="/admin/">Open admin</a>');
  } catch (error) {
    console.error('Administrator setup failed:', error?.name, error?.code ?? '');
    return page('<h1>Setup unavailable</h1><p>Try again later.</p>', 503);
  }
}
