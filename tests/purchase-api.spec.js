import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const customer = {
  name: 'Test Customer', email: 'buyer@example.test', phone: '+79991234567',
  city: 'Moscow', address: 'Sample street 1', postalCode: '123456',
};

async function catalog(request) {
  return (await request.get('/api/catalog')).json();
}

const quote = (request, items, promo = '') => request.post('/api/cart/quote', { data: { items, promo } });
const order = (request, data, key = randomUUID()) =>
  request.post('/api/orders', { data, headers: { 'Idempotency-Key': key } });

test('empty cart and invalid quantities or promo codes', async ({ request }) => {
  const empty = await quote(request, []);
  expect(await empty.json()).toMatchObject({ total: 0, delivery: 0 });
  const sku = (await catalog(request)).products[0].variants[0].sku;
  expect((await quote(request, [{ sku, quantity: 0 }])).status()).toBe(400);
  expect((await quote(request, [{ sku, quantity: 1 }, { sku, quantity: 1 }])).status()).toBe(400);
  expect((await quote(request, [{ sku, quantity: 1 }], 'BAD')).status()).toBe(422);
});

test('quote calculates price, discount and delivery on server', async ({ request }) => {
  const product = (await catalog(request)).products[0];
  const variant = product.variants.find((item) => item.stock >= 2);
  const response = await quote(request, [{ sku: variant.sku, quantity: 2 }], ' sale ');
  const subtotal = product.price * 2;
  expect(await response.json()).toMatchObject({
    subtotal, discount: Math.round(subtotal * .2), delivery: 490,
    total: subtotal - Math.round(subtotal * .2) + 490, discountPercent: 20,
  });
});

test('invalid customer and stale price do not create an order', async ({ request }) => {
  const product = (await catalog(request)).products[1];
  const variant = product.variants.find((item) => item.stock > 0);
  const items = [{ sku: variant.sku, quantity: 1 }];
  const summary = await (await quote(request, items)).json();
  const payload = { items, promo: '', expectedTotal: summary.total, customer };
  const invalid = await order(request, { ...payload, customer: { ...customer, email: 'invalid' } });
  expect(invalid.status()).toBe(400);
  expect(await invalid.json()).toMatchObject({ code: 'INVALID_CUSTOMER', fields: ['email'] });
  const key = randomUUID();
  const stale = await order(request, { ...payload, expectedTotal: summary.total + 1 }, key);
  expect(stale.status()).toBe(409);
  expect(await stale.json()).toMatchObject({ code: 'TOTAL_CHANGED' });
  expect((await request.get('/api/orders/receipt', { headers: { 'Idempotency-Key': key } })).status()).toBe(404);
});

test('checkout reserves exact variant and retries return a single receipt', async ({ request }) => {
  const product = (await catalog(request)).products[2];
  const variant = product.variants.find((item) => item.stock >= 2);
  const items = [{ sku: variant.sku, quantity: 2 }];
  const summary = await (await quote(request, items)).json();
  const payload = { items, promo: '', expectedTotal: summary.total, customer };
  const key = randomUUID();
  const first = await order(request, payload, key);
  expect(first.status()).toBe(201);
  const receipt = await first.json();
  const retry = await order(request, payload, key);
  expect(retry.status()).toBe(200);
  expect(await retry.json()).toEqual(receipt);
  const recovered = await request.get('/api/orders/receipt', { headers: { 'Idempotency-Key': key } });
  expect(await recovered.json()).toEqual(receipt);
  const conflict = await order(request, { ...payload, customer: { ...customer, name: 'Another customer' } }, key);
  expect(await conflict.json()).toMatchObject({ code: 'CHECKOUT_KEY_USED' });
  const updated = (await catalog(request)).products.find((item) => item.sku === product.sku);
  expect(updated.variants.find((item) => item.sku === variant.sku).stock).toBe(variant.stock - 2);
  for (const other of product.variants.filter((item) => item.sku !== variant.sku)) {
    expect(updated.variants.find((item) => item.sku === other.sku).stock).toBe(other.stock);
  }
});

test('concurrent checkout cannot oversell the last stock', async ({ request }) => {
  const product = (await catalog(request)).products[3];
  const variant = product.variants.find((item) => item.stock > 0);
  const items = [{ sku: variant.sku, quantity: variant.stock }];
  const summary = await (await quote(request, items)).json();
  const payload = { items, promo: '', expectedTotal: summary.total, customer };
  const responses = await Promise.all([order(request, payload), order(request, payload)]);
  expect(responses.map((response) => response.status()).sort()).toEqual([201, 409]);
  expect(await responses.find((response) => response.status() === 409).json()).toMatchObject({ code: 'STOCK_CHANGED' });
  expect((await quote(request, [{ sku: variant.sku, quantity: 1 }])).status()).toBe(409);
});
