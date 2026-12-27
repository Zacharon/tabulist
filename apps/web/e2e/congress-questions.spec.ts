import { expect, test } from '@playwright/test';

test('Congress filters actual roll calls by bill and restores them when cleared', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/congress#all');
  const feed = page.getByRole('region', { name: 'All recorded votes' });
  const input = feed.getByRole('searchbox', { name: 'Filter votes' });
  const status = feed.getByRole('status');
  const votes = feed.locator('ol > li');
  const linked = feed.getByRole('link', { name: /^View [A-Z]+ \d+$/ }).first();
  await expect(linked).toBeVisible();
  const label = await linked.innerText();
  const original = await status.innerText();
  const count = await votes.count();
  expect(count).toBeGreaterThan(0);
  await input.fill(label.slice('View '.length));
  await expect(status).toHaveText(/^[1-9]\d* roll calls?$/);
  for (const row of await votes.all()) {
    await expect(row.getByRole('link', { name: label, exact: true })).toBeVisible();
  }
  await input.fill('?');
  await expect(status).toContainText('0 roll calls match');
  await expect(votes).toHaveCount(0);
  await input.clear();
  await expect(status).toHaveText(original);
  await expect(votes).toHaveCount(count);
  expect(errors).toEqual([]);
});
