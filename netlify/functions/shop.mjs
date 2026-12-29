import { resolve } from 'node:path';
import serverless from 'serverless-http';
import { getConnectionString } from '@netlify/database';
import { openPostgres } from '../../server/postgres.js';
import { createApp } from '../../server/app.js';

let running;

export function createShopHandler(database, distDir = resolve(process.cwd(), 'dist')) {
  const handle = serverless(createApp(database, { distDir }), { binary: ['image/webp'] });

  return async (request, context) => {
    const url = new URL(request.url);
    let path = url.pathname.replace(/^\/\.netlify\/functions\/shop(?=\/|$)/, '') || '/';
    if (/^\/(catalog(?:\/(?:casual|formal|party|gym))?|new-arrivals|top-selling|sale|contact|delivery|cart|checkout|admin)$/.test(path)) {
      path += '/';
    }
    const headers = Object.fromEntries(request.headers);
    headers.host ??= url.host;
    delete headers['accept-encoding'];
    const body = request.body ? Buffer.from(await request.arrayBuffer()) : '';
    const result = await handle({
      version: '2.0',
      rawPath: path,
      rawQueryString: url.search.slice(1),
      headers,
      body,
      requestContext: {
        requestId: context.requestId,
        http: { method: request.method, sourceIp: context.ip },
      },
    });
    const responseHeaders = new Headers(result.headers);
    for (const cookie of result.cookies ?? []) responseHeaders.append('Set-Cookie', cookie);
    for (const header of ['connection', 'keep-alive', 'transfer-encoding']) responseHeaders.delete(header);
    const empty = request.method === 'HEAD' || [204, 205, 304].includes(result.statusCode);
    const responseBody = empty ? null : Buffer.from(result.body, result.isBase64Encoded ? 'base64' : 'utf8');
    return new Response(responseBody, { status: result.statusCode, headers: responseHeaders });
  };
}

export default async function shop(request, context) {
  try {
    if (!running) {
      // Netlify Database credentials are available in the modern Functions runtime.
      const connectionString = process.env.NETLIFY_DB_URL || process.env.DATABASE_URL || getConnectionString();
      for (const name of ['SITE_ORIGIN', 'ADMIN_ORIGIN']) {
        const value = globalThis.Netlify?.env?.get(name);
        if (value) process.env[name] = value;
      }
      running = createShopHandler(openPostgres(connectionString));
    }
    return await running(request, context);
  } catch (error) {
    console.error('Could not serve the store:', error?.name, error?.code ?? '');
    return Response.json({ code: 'STORE_UNAVAILABLE' }, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
}
