import { expect, test } from '@playwright/test';

test('phone users choose a second Wren without losing the first', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/compare?ids=missing,wren-willowmere&add=Wren');
  const main = page.getByRole('main');
  await expect(main.getByRole('alert')).toContainText('missing');
  await expect(main.getByRole('status')).toContainText('Wren Willowmere is already chosen');
  const next = main.getByRole('status').getByRole('link', { name: /Philippa Wrenfield/ });
  await next.focus();
  await next.press('Enter');
  await expect(page).toHaveURL(/ids=wren-willowmere,philippa-wrenfield$/);
  const comparison = main.getByRole('region', { name: 'Comparison', exact: true });
  await expect(comparison).toBeVisible();
  await expect(comparison.locator('ul li a')).toHaveText(['Wren Willowmere', 'Philippa Wrenfield']);
  await expect(comparison.getByRole('link', { name: /^Remove / })).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
