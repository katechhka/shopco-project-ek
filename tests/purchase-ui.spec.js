import { test, expect } from '@playwright/test';

test('search, separate colour/size variants, promo, checkout and receipt', async ({ page }) => {
  await page.goto('/catalog/?q=gradient');
  await expect(page.locator('.catalog__grid article')).toHaveCount(2);
  await page.locator('.catalog__grid article a[href*="color=wht"]').click();
  await page.getByRole('button', { name: 'Large', exact: true }).click();
  await page.getByRole('button', { name: 'Increase quantity' }).click();
  await page.getByRole('button', { name: 'Add to Cart' }).click();
  await expect(page.locator('.cart-preview__badge')).toHaveText('2');
  await page.getByRole('button', { name: 'Medium', exact: true }).click();
  await expect(page.locator('[data-quantity]')).toHaveText('1');
  await page.getByRole('button', { name: 'Add to Cart' }).click();
  await page.getByRole('link', { name: 'Black', exact: true }).click();
  await expect(page.locator('[data-quantity]')).toHaveText('1');
  await page.getByRole('button', { name: 'Add to Cart' }).click();
  await expect(page.locator('.cart-preview__badge')).toHaveText('4');
  await page.goto('/cart/');
  await expect(page.locator('.cart-item')).toHaveCount(3);
  await expect(page.locator('.cart-preview__badge')).toHaveText('4');
  await page.locator('input[name=promo]').fill('BAD');
  await page.locator('.cart-summary__promo button[type=submit]').click();
  await expect(page.locator('#cart-promo-status')).toContainText('Invalid');
  await page.locator('input[name=promo]').fill('SALE');
  await page.locator('.cart-summary__promo button[type=submit]').click();
  await expect(page.locator('[data-discount-row]')).toBeVisible();
  await page.locator('.cart-summary__checkout').click();
  await expect(page.locator('[data-checkout-form]')).toBeVisible();
  for (const [name, value] of Object.entries({
    name: 'Browser Test', email: 'browser@example.test', phone: '+79991112233',
    city: 'Moscow', postalCode: '123456', address: 'Sample street 2',
  })) {
    await page.locator(`[data-checkout-form] [name="${name}"]`).fill(value);
  }
  await page.locator('[data-checkout-form] button[type=submit]').click();
  await expect(page.locator('[data-order-confirmation]')).toBeVisible();
  const number = await page.locator('[data-order-number]').textContent();
  expect(number).toMatch(/^SC-/);
  await expect(page.locator('.cart-preview__badge')).toBeHidden();
  await page.reload();
  await expect(page.locator('[data-order-number]')).toHaveText(number);
  await page.goto('/cart/');
  await expect(page.locator('[data-cart-empty]')).toBeVisible();
});

test('mobile filter and cart quantity/removal with keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/catalog/');
  await page.locator('[data-filters-open]').click();
  await expect(page.locator('.catalog-filters-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-filters-open]')).toBeFocused();
  await page.goto('/catalog/casual/?product=cs-004&color=blu');
  await page.getByRole('button', { name: 'Add to Cart' }).click();
  await page.goto('/cart/');
  const row = page.locator('.cart-item').first();
  await row.locator('[data-action=increase]').click();
  await expect(row.locator('[data-quantity]')).toHaveText('2');
  await row.locator('[data-action=decrease]').click();
  await expect(page.locator('.cart-preview__badge')).toHaveText('1');
  await row.locator('[data-action=remove]').click();
  await expect(page.locator('[data-cart-empty]')).toBeVisible();
  await expect(page.locator('.cart-preview__badge')).toBeHidden();
});
