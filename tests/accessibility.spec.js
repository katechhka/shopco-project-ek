import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function assertAccessible(page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))).toEqual([]);
}

for (const [name, route, ready] of [
  ['homepage', '/', '#arrivals-list .product-card'],
  ['catalog', '/catalog/', '.catalog__grid .product-card'],
  ['product', '/catalog/casual/?product=cs-001&color=wht', '.product-detail__title'],
  ['contact', '/contact/', '.support-select__trigger'],
  ['delivery', '/delivery/', '#returns'],
]) {
  test(`WCAG automated checks — ${name}`, async ({ page }) => {
    await page.goto(route);
    await page.locator(ready).first().waitFor({ state: 'visible' });
    await assertAccessible(page);
  });
}

test('WCAG automated checks — cart and checkout', async ({ page }) => {
  await page.goto('/catalog/casual/?product=cs-001&color=wht');
  await page.getByRole('button', { name: 'Add to Cart' }).click();
  await page.goto('/cart/');
  await page.locator('.cart-item').first().waitFor();
  await assertAccessible(page);
  await page.locator('.cart-summary__checkout').click();
  await page.locator('[data-checkout-form]').waitFor();
  await assertAccessible(page);
});

test('keyboard navigation and mobile filter dialog', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/catalog/');
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip-link')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
  await page.locator('[data-filters-open]').click();
  await expect(page.locator('.catalog-filters-dialog')).toBeVisible();
  await assertAccessible(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-filters-open]')).toBeFocused();
});
