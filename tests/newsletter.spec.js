import { test, expect } from '@playwright/test';
import { testAdmin } from './admin-fixture.js';

const endpoint = '/api/newsletter';
const list = '/api/admin/subscribers';

async function signIn(request) {
  const response = await request.post('/api/admin/session', {
    headers: { Origin: 'http://127.0.0.1:5190' },
    data: testAdmin,
  });
  expect(response.ok()).toBeTruthy();
}

test('newsletter validates addresses, handles concurrent duplicates and protects the list', async ({ request }) => {
  expect((await request.get(list)).status()).toBe(401);
  for (const email of ['', 'bad-email', 'bad\u0000@example.test']) {
    const response = await request.post(endpoint, { data: { email } });
    expect(response.status()).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'INVALID_EMAIL' });
  }
  for (const response of await Promise.all([
    request.post(endpoint, { data: { email: '  Demo@EXAMPLE.TEST  ' } }),
    request.post(endpoint, { data: { email: 'demo@example.test' } }),
  ])) {
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ subscribed: true });
  }
  await signIn(request);
  const response = await request.get(list);
  const data = await response.json();
  expect(data.subscribers.filter(({ email }) => email === 'demo@example.test')).toHaveLength(1);
  expect((await request.get(list + '?page=0')).status()).toBe(400);
});

test('newsletter works from the storefront and the subscriber appears in admin', async ({ page }) => {
  await page.goto('/');
  const form = page.locator('.newsletter__form');
  const email = form.getByRole('textbox', { name: 'Email address' });
  const button = form.getByRole('button', { name: 'Subscribe to Newsletter' });
  const status = form.getByRole('status');
  await button.click();
  await expect(status).toContainText('valid email');
  await email.fill('browser-news@example.test');
  await page.route('**/api/newsletter', (route) => route.abort());
  await button.click();
  await expect(status).toContainText('Could not subscribe');
  await expect(email).toHaveValue('browser-news@example.test');
  await page.unroute('**/api/newsletter');
  await button.click();
  await expect(status).toContainText('subscription is registered');
  await expect(email).toHaveValue('');

  await page.goto('/delivery/');
  await page.locator('.newsletter__form input').fill('BROWSER-NEWS@example.test');
  await page.locator('.newsletter__submit').click();
  await expect(page.locator('#newsletter-status')).toContainText('subscription is registered');

  await page.goto('/admin/');
  await page.locator('[data-login-form] input[name=email]').fill(testAdmin.email);
  await page.locator('[data-login-form] input[name=password]').fill(testAdmin.password);
  await page.locator('[data-login-form] button[type=submit]').click();
  await page.getByRole('button', { name: 'Subscribers' }).click();
  await expect(page.locator('[data-subscriber-rows] tr').filter({ hasText: 'browser-news@example.test' })).toHaveCount(1);
});

test('admin paginates subscribers without losing or repeating entries', async ({ request }) => {
  for (let index = 0; index < 21; index++) {
    const response = await request.post(endpoint, { data: { email: `pagination-${index}@example.test` } });
    expect(response.ok()).toBeTruthy();
  }
  await signIn(request);
  const first = await (await request.get(list + '?page=1')).json();
  const second = await (await request.get(list + '?page=2')).json();
  expect(first.subscribers).toHaveLength(20);
  expect(first.hasNext).toBe(true);
  const all = [...first.subscribers, ...second.subscribers].map(({ email }) => email);
  expect(new Set(all).size).toBe(all.length);
  expect(all.filter((email) => email.startsWith('pagination-'))).toHaveLength(21);
});
