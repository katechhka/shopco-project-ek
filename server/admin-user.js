import { Writable } from 'node:stream';
import { createInterface } from 'node:readline/promises';
import { hashPassword, normalizeEmail } from './admin-auth.js';
import { migrate, openDatabase } from './database.js';

async function readPassword() {
  if (process.env.SHOP_CO_ADMIN_PASSWORD) return process.env.SHOP_CO_ADMIN_PASSWORD;
  if (!process.stdin.isTTY) throw new Error('Run this command in a terminal or set SHOP_CO_ADMIN_PASSWORD securely.');
  const muted = new Writable({ write(chunk, encoding, done) { done(); } });
  const prompt = createInterface({ input: process.stdin, output: muted, terminal: true });
  try {
    process.stdout.write('Password: ');
    const password = await prompt.question('');
    process.stdout.write('\nRepeat password: ');
    if (await prompt.question('') !== password) throw new Error('Passwords do not match.');
    return password;
  } finally {
    prompt.close();
    process.stdout.write('\n');
  }
}

async function run() {
  const args = process.argv.slice(2);
  const reset = args.includes('--reset');
  const [value] = args.filter((arg) => arg !== '--reset');
  const email = normalizeEmail(value);
  if (!email || args.length !== (reset ? 2 : 1)) throw new Error('Use npm run admin:user -- <email> [--reset].');
  const passwordHash = await hashPassword(await readPassword());
  const external = process.env.DATABASE_URL;
  const database = await openDatabase({ connectionString: external, dataDir: process.env.SHOP_CO_DATA_DIR });
  try {
    await migrate(database, { seed: !external || process.env.SHOP_CO_SEED_DEMO === '1' });
    await database.transaction(async (transaction) => {
      const { rows: [account] } = reset
        ? await transaction.query('UPDATE administrators SET password_hash = $1 WHERE email = $2 RETURNING id', [passwordHash, email])
        : await transaction.query('INSERT INTO administrators (password_hash, email) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id', [passwordHash, email]);
      if (!account) throw new Error(reset ? 'Administrator not found.' : 'Administrator already exists. Use --reset to change the password.');
      if (reset) await transaction.query('DELETE FROM admin_sessions WHERE administrator_id = $1', [account.id]);
    });
    console.log(reset ? 'Password updated. Existing sessions have been signed out.' : 'Administrator created.');
  } finally {
    await database.close();
  }
}

try {
  await run();
} catch (error) {
  console.error(error.code ? 'Could not update the administrator. Check the database connection.' : error.message);
  process.exitCode = 1;
}
