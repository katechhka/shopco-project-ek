import { join, resolve } from 'node:path';
import express from 'express';
import { catalog, parseQuote, quote } from './catalog.js';
import { parseOrder, placeOrder, recoverOrder } from './orders.js';
import { saveContact } from './contact.js';
import { subscribe } from './newsletter.js';
import { adminRoutes } from './admin.js';
import compression from 'compression';
import { registerSeo } from './seo.js';

const dist = resolve('dist');

export function createApp(database, { distDir = dist } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(compression());

  const api = express.Router();
  api.use((request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });
  api.use('/admin', adminRoutes(database));

  api.get('/catalog', async (request, response) => {
    response.json(await catalog(database));
  });
  api.get('/media/:id', async (request, response) => {
    const { id } = request.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return response.sendStatus(404);
    }
    const { rows: [image] } = await database.query('SELECT content FROM product_media WHERE id = $1', [id]);
    if (!image) return response.sendStatus(404);
    response.set('Cache-Control', 'public, max-age=31536000, immutable');
    response.set('X-Content-Type-Options', 'nosniff');
    response.type('image/webp').send(Buffer.from(image.content));
  });

  api.post('/cart/quote', express.json({ limit: '16kb' }), async (request, response) => {
    const input = parseQuote(request.body);
    if (!input) {
      response.status(400).json({ code: 'INVALID_CART' });
      return;
    }
    const result = await quote(database, input);
    response.status(result.status).json(result.body);
  });
  api.post('/orders', express.json({ limit: '16kb' }), async (request, response) => {
    const input = parseOrder(request.body, request.get('Idempotency-Key'));
    if (input.error) {
      response.status(400).json(input.error);
      return;
    }
    const result = await placeOrder(database, input);
    response.status(result.status).json(result.body);
  });
  api.get('/orders/receipt', async (request, response) => {
    const receipt = await recoverOrder(database, request.get('Idempotency-Key'));
    if (!receipt) {
      response.status(404).json({ code: 'NOT_FOUND' });
      return;
    }
    response.json(receipt);
  });
  api.post('/contact', express.json({ limit: '16kb' }), async (request, response) => {
    const result = await saveContact(database, request.body);
    response.status(result.status).json(result.body);
  });
  api.post('/newsletter', express.json({ limit: '4kb' }), async (request, response) => {
    const result = await subscribe(database, request.body);
    response.status(result.status).json(result.body);
  });
  api.use((request, response) => response.status(404).json({ code: 'NOT_FOUND' }));
  api.use((error, request, response, next) => {
    if (response.headersSent) return next(error);
    if (error.status === 400 || error.status === 413) {
      return response.status(error.status).json({ code: request.originalUrl.startsWith('/api/admin/') ? 'INVALID_REQUEST' : 'INVALID_CART' });
    }
    console.error('Store API request failed.');
    response.status(503).json({ code: 'STORE_UNAVAILABLE' });
  });

  app.use('/api', api);
  registerSeo(app, database, distDir);
  app.use('/assets', express.static(join(distDir, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use('/images/optimized', express.static(join(distDir, 'images/optimized'), { maxAge: '1d' }));
  app.use(express.static(distDir));
  return app;
}

