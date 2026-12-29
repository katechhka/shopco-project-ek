import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { start } from './index.js';

const host = '127.0.0.1';
const port = 4179;

async function ensureApi() {
  let response;
  try {
    response = await fetch(`http://${host}:${port}/api/admin/session`, { signal: AbortSignal.timeout(3000) });
  } catch (error) {
    if (error.cause?.code !== 'ECONNREFUSED') throw error;
    return start({ host, port });
  }

  const session = await response.json().catch(() => null);
  if (response.status !== 401 || session?.code !== 'ADMIN_REQUIRED') {
    throw new Error(`Port ${port} is in use by a different or outdated service. Stop it before starting SHOP.CO.`);
  }
  console.log(`Using the SHOP.CO API already running on port ${port}.`);
  return null;
}

const require = createRequire(import.meta.url);
const manifest = require.resolve('vite/package.json');
const vite = resolve(dirname(manifest), require(manifest).bin.vite);
const closeApi = await ensureApi();

try {
  const child = spawn(process.execPath, [vite, '--host', host, ...process.argv.slice(2)], { stdio: 'inherit' });
  const stop = () => child.kill();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const [code] = await once(child, 'exit');
    process.exitCode = code ?? 0;
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
} finally {
  if (closeApi) await closeApi();
}
