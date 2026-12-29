import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { migrate, openDatabase } from './database.js';
import { createApp } from './app.js';

export { createApp };

export async function start({ port = Number(process.env.PORT ?? 4179), host = process.env.HOST ?? '127.0.0.1' } = {}) {
  const external = process.env.DATABASE_URL;
  const database = await openDatabase({ connectionString: external, dataDir: process.env.SHOP_CO_DATA_DIR });
  try {
    await migrate(database, { seed: !external || process.env.SHOP_CO_SEED_DEMO === '1' });
    const server = createApp(database, { distDir: fileURLToPath(new URL('../dist/', import.meta.url)) }).listen(port, host);
    await once(server, 'listening');
    console.log(`SHOP.CO is available at http://${host}:${server.address().port}`);
    return async () => {
      await new Promise((resolve) => server.close(resolve));
      await database.close();
    };
  } catch (error) {
    await database.close();
    throw error;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const close = await start();
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => void close());
  }
}
