import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const options = { N: 2 ** 17, r: 8, p: 1, maxmem: 192 * 1024 * 1024 };
const cookieName = 'shop_co_admin';
const sessionHours = 8;
const loginWindow = 15 * 60 * 1000;
const dummyHash = '0'.repeat(32) + ':' + '0'.repeat(128);

function digest(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function normalizeEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 256) {
    throw new Error('Use a password with at least 12 characters and at most 256 UTF-8 bytes.');
  }
  const salt = randomBytes(16);
  const bytes = await derive(password, salt, 64, options);
  return salt.toString('hex') + ':' + bytes.toString('hex');
}

async function verifyPassword(password, encoded) {
  const [salt, key] = encoded.split(':');
  const bytes = await derive(password, Buffer.from(salt, 'hex'), 64, options);
  return timingSafeEqual(bytes, Buffer.from(key, 'hex'));
}

function readToken(request) {
  const pair = request.get('Cookie')?.split(';').find((value) => value.trimStart().startsWith(cookieName + '='));
  const token = pair?.trim().slice(cookieName.length + 1);
  return /^[a-f0-9]{64}$/.test(token ?? '') ? token : null;
}

export function adminAuth(database, configuredOrigin = process.env.ADMIN_ORIGIN) {
  const origin = configuredOrigin ? new URL(configuredOrigin) : null;
  if (origin && (origin.protocol !== 'https:' || origin.origin !== configuredOrigin)) {
    throw new Error('ADMIN_ORIGIN must be an HTTPS origin without a trailing slash.');
  }
  const cookie = { httpOnly: true, sameSite: 'strict', secure: Boolean(origin), path: '/api/admin' };
  const attempts = new Map();
  let activeChecks = 0;

  function allowRequest(request, response, next) {
    const writing = request.method !== 'GET' && request.method !== 'HEAD';
    const source = request.get('Origin');
    let local = false;
    try {
      const host = new URL('http://' + request.get('Host'));
      local = ['127.0.0.1', 'localhost', '[::1]'].includes(host.hostname) &&
        (!writing || source === host.origin);
    } catch {
      // An invalid Host is never accepted as a local origin.
    }
    if (origin ? writing && source !== origin.origin : !local) {
      response.status(403).json({ code: 'ORIGIN_NOT_ALLOWED' });
      return;
    }
    next();
  }

  async function requireAdmin(request, response, next) {
    const token = readToken(request);
    if (token) {
      const tokenHash = digest(token);
      const { rows: [admin] } = await database.query(`
        SELECT a.email FROM admin_sessions s JOIN administrators a ON a.id = s.administrator_id
        WHERE s.token_hash = $1 AND s.expires_at > now()
      `, [tokenHash]);
      if (admin) {
        request.admin = admin;
        request.adminTokenHash = tokenHash;
        next();
        return;
      }
    }
    response.status(401).json({ code: 'ADMIN_REQUIRED' });
  }

  async function signIn(request, response) {
    const email = normalizeEmail(request.body?.email);
    const password = request.body?.password;
    if (!email || typeof password !== 'string' || !password.length || Buffer.byteLength(password) > 256) {
      response.status(401).json({ code: 'INVALID_CREDENTIALS' });
      return;
    }

    const now = Date.now();
    for (const [ip, attempt] of attempts) if (attempt.until <= now) attempts.delete(ip);
    const ip = request.ip;
    const attempt = attempts.get(ip) ?? { count: 0, until: now + loginWindow };
    if (attempt.count >= 8 || activeChecks >= 2 || (!attempts.has(ip) && attempts.size >= 512)) {
      response.set('Retry-After', String(attempt.count >= 8 ? Math.ceil((attempt.until - now) / 1000) : 5));
      response.status(429).json({ code: 'TRY_LATER' });
      return;
    }
    attempts.set(ip, attempt);
    attempt.count++;
    activeChecks++;
    let account;
    let verified;
    try {
      const { rows } = await database.query('SELECT id, email, password_hash FROM administrators WHERE email = $1', [email]);
      account = rows[0];
      verified = await verifyPassword(password, account?.password_hash ?? dummyHash);
    } finally {
      activeChecks--;
    }

    if (!account || !verified) {
      response.status(401).json({ code: 'INVALID_CREDENTIALS' });
      return;
    }
    attempts.delete(ip);
    const token = randomBytes(32).toString('hex');
    await database.transaction(async (transaction) => {
      const { rows } = await transaction.query(
        'SELECT id FROM administrators WHERE id = $1 AND password_hash = $2 FOR SHARE', [account.id, account.password_hash],
      );
      if (!rows.length) return;
      const previous = readToken(request);
      if (previous) await transaction.query('DELETE FROM admin_sessions WHERE token_hash = $1', [digest(previous)]);
      await transaction.query('DELETE FROM admin_sessions WHERE expires_at <= now()');
      await transaction.query(
        'INSERT INTO admin_sessions (token_hash, administrator_id, expires_at) VALUES ($1, $2, now() + $3 * interval \'1 hour\')',
        [digest(token), account.id, sessionHours],
      );
      response.locals.signedIn = true;
    });
    if (!response.locals.signedIn) {
      response.status(401).json({ code: 'INVALID_CREDENTIALS' });
      return;
    }
    response.cookie(cookieName, token, { ...cookie, maxAge: sessionHours * 3600000 });
    response.json({ email: account.email });
  }

  async function signOut(request, response) {
    await database.query('DELETE FROM admin_sessions WHERE token_hash = $1', [request.adminTokenHash]);
    response.clearCookie(cookieName, cookie);
    response.status(204).end();
  }

  return { allowRequest, requireAdmin, signIn, signOut };
}
