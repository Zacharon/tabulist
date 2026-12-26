import { expect, test } from '@playwright/test';
import { stampZipList } from './support/zip-list';

test('the Congress page resolves a roll call against the same download after reload', async ({
  page,
}) => {
  await page.goto('/congress#all');
  const first = page.locator('main a[href^="/congress#vote-"]').first();
  await expect(first).toBeVisible();
  const href = await first.getAttribute('href');
  await first.click();
  await expect(page.getByLabel('Member name')).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(href ?? '');
  await expect(page.getByLabel('Member name')).toBeVisible();
  await page.getByRole('link', { name: 'This week', exact: true }).click();
  const { congress } = await (await page.request.get('/data/v1/congress.json')).json();
  await stampZipList(page, congress);
  const zip = page.getByLabel('Your ZIP code');
  await zip.fill('60614');
  await zip.press('Enter');
  await expect(page.getByRole('button', { name: 'Illinois, District 5' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Illinois, District 7' })).toBeVisible();
  expect(page.url()).not.toContain('60614');
});

test('malformed currency is explained without changing the filter to twelve dollars', async ({
  page,
}) => {
  await page.goto('/payments?source=WA&minDollars=1%2C2');
  await expect(page.getByRole('alert').filter({ hasText: 'Invalid filter' })).toBeVisible();
  await page.getByRole('link', { name: 'Reset filters' }).click();
  await expect(page.getByRole('heading', { name: 'Campaign payments', exact: true })).toBeVisible();
});
