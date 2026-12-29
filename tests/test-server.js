import { PGlite } from '@electric-sql/pglite';
import { once } from 'node:events';
import { migrate } from '../server/database.js';
import { createApp } from '../server/index.js';
import { hashPassword } from '../server/admin-auth.js';
import { testAdmin } from './admin-fixture.js';

const db = await PGlite.create();
const database = { query: db.query.bind(db), transaction: db.transaction.bind(db) };
await migrate(database, { seed: true });
await database.query('INSERT INTO administrators (email, password_hash) VALUES ($1, $2)', [
  testAdmin.email, await hashPassword(testAdmin.password),
]);
const server = createApp(database).listen(5190, '127.0.0.1');
await once(server, 'listening');
async function stop() {
  await new Promise((resolve) => server.close(resolve));
  await db.close();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
