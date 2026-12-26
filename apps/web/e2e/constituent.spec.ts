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

test('a Speaker election says what Yea and Nay mean, in the list and on its own page', async ({
  page,
}) => {
  const note =
    'In a Speaker election, Yea means a vote for Jeffries, who had the most votes but not a majority. Nay means a vote for someone else.';
  await page.route('**/data/v1/congress.json', async (route) => {
    const file = await (await route.fetch()).json();
    const vote = file.votes.find(
      (v: { rollcall: { chamber: string } }) => v.rollcall.chamber === 'house',
    );
    Object.assign(vote.rollcall, { question: 'Election of the Speaker', result: 'Jeffries' });
    Object.assign(vote, { bill: null, description: null, sourceTally: { yea: 212, nay: 222 } });
    await route.fulfill({ json: file });
  });
  await page.goto('/congress#all');
  await expect(page.getByText(note)).toHaveCount(1);
  await page.getByRole('link', { name: 'Election of the Speaker' }).click();
  await expect(page.getByRole('heading', { name: 'Jeffries', exact: true })).toBeVisible();
  await expect(page.getByText(note)).toBeVisible();
});

test('malformed currency is explained without changing the filter to twelve dollars', async ({
  page,
}) => {
  await page.goto('/payments?source=WA&minDollars=1%2C2');
  await expect(page.getByRole('alert').filter({ hasText: 'Invalid filter' })).toBeVisible();
  await page.getByRole('link', { name: 'Reset filters' }).click();
  await expect(page.getByRole('heading', { name: 'Campaign payments', exact: true })).toBeVisible();
});
