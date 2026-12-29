import { test, expect } from '@playwright/test';

test('sitemap lists public pages and distinct colour cards', async ({ request }) => {
  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.ok()).toBeTruthy();
  const text = await sitemap.text();
  expect(text).toContain('/contact/</loc>');
  expect(text).toContain('/catalog/casual/?product=cs-001&amp;color=wht');
  expect(text).toContain('/catalog/casual/?product=cs-001&amp;color=blk');
  expect(text).not.toContain('/checkout/</loc>');
  expect(text).not.toContain('/admin/</loc>');
  expect(await (await request.get('/robots.txt')).text()).toContain('/sitemap.xml');
});

test('product SEO metadata works without client JavaScript', async ({ request }) => {
  const response = await request.get('/catalog/casual/?product=cs-001&color=blk');
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toMatch(/<title>[^<]*Black[^<]*<\/title>/);
  expect(html).toContain('rel="canonical"');
  const structured = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  expect(structured).toMatchObject({ '@type': 'Product', color: 'Black', offers: { priceCurrency: 'RUB' } });
  expect((await request.get('/catalog/casual/?product=missing')).status()).toBe(404);
});

test('private and search pages are marked noindex', async ({ request }) => {
  for (const path of ['/cart/', '/checkout/', '/admin/', '/catalog/?q=jeans']) {
    const response = await request.get(path);
    expect(response.headers()['x-robots-tag']).toContain('noindex');
    expect(await response.text()).toMatch(/<meta name="robots" content="noindex/);
  }
});
