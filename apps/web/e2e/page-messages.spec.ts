import type { CapabilityName, CapabilityOutput } from '@civic-ledger/core';
import { expect, type Page, test } from '@playwright/test';

/** What pages say when an address or a typed name asks for something unusual, and what forms keep. */
async function ask<N extends CapabilityName>(page: Page, name: N, input: object) {
  const reply = await page.request.get(
    `/api/v1/${name}?input=${encodeURIComponent(JSON.stringify(input))}`,
  );
  expect(reply.status(), name).toBe(200);
  return (await reply.json()) as CapabilityOutput<N>;
}

test('Compare never adds a guess, and says why a name adds nobody', async ({ page }) => {
  const status = page.getByRole('main').getByRole('status');
  await page.goto('/compare?add=Dunmera');
  await expect(status).toContainText('Nobody is named “Dunmera”. These are the closest:');
  await expect(status.getByRole('link', { name: /Dana Dunmere/ })).toBeVisible();
  await expect(page).toHaveURL(/add=Dunmera$/);

  await page.goto('/compare?ids=dana-dunmere&add=Dana+Dunmere');
  await expect(status).toHaveText('Dana Dunmere is already chosen.');

  const many = await ask(page, 'people.search', { q: 'a', limit: 1 });
  expect(many.total).toBeGreaterThan(8);
  await page.goto('/compare?add=a');
  await expect(status).toContainText(`The first 8 of ${many.total}.`);
});

test('Compare does not count someone who is not on file as chosen', async ({ page }) => {
  await page.goto('/compare?ids=nobody-here');
  await expect(page.getByRole('alert')).toContainText('A member in this link was not found');
  await expect(page.getByText(/of 4 chosen/)).toHaveCount(0);
  await page.getByLabel('Add a member').fill('Dunmere');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page).toHaveURL(/ids=dana-dunmere$/);
});

test('a member page keeps its votes when an address asks past them', async ({ page }) => {
  const { rows } = await ask(page, 'explore.table', { filters: { chamber: 'house' }, limit: 1 });
  const slug = rows[0]?.slug;
  // A representative votes on no nominee, so the usual list answers.
  await page.goto(`/people/${slug}?nominees=1`);
  await expect(page.locator('#votes [data-rollcall]').first()).toBeVisible();
  await page.goto(`/people/${slug}?vpage=10002`);
  await expect(page.locator('#votes')).toContainText('so this page is empty');
});

test('a former member’s estimate is not described as a chart that is not there', async ({
  page,
}) => {
  const { rows } = await ask(page, 'explore.table', { filters: { scope: 'all' }, limit: 100 });
  const former = rows.find((r) => !r.isCurrent && r.dwNominateDim1 !== null);
  await page.goto(`/people/${former?.slug}`);
  const scores = page.locator('#scores');
  await expect(scores).toContainText('DW-NOMINATE estimate,');
  await expect(scores).not.toContainText('Each dot is a member');
});

test('framework results past the last page say so', async ({ page }) => {
  const { items } = await ask(page, 'frameworks.list', {});
  await page.goto(`/frameworks?f=${items[0]?.slug}&page=999`);
  await expect(page.getByText('This list is shorter than that.')).toBeVisible();
  await page.getByRole('link', { name: 'Go to the first page' }).click();
  await expect(page.getByRole('table', { name: /Alignment with this framework/ })).toBeVisible();
});

test('the Senate’s races are not headed by a winner nobody has listed', async ({ page }) => {
  await page.goto('/races?chamber=senate');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^\d{4} Senate races$/);
});

test('typing in Explore keeps its spaces, and a cleared filter stays cleared', async ({ page }) => {
  await page.goto('/explore?chamber=senate');
  const name = page.getByLabel('Name', { exact: true });
  await name.pressSequentially('avery ');
  await expect(page).toHaveURL(/q=avery(&|$)/);
  await expect(name).toHaveValue('avery ');

  await name.fill('dana');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).not.toHaveURL(/chamber=/);
  // Longer than the box waits before it searches.
  await page.waitForTimeout(700);
  await expect(page).not.toHaveURL(/q=/);
  await expect(name).toHaveValue('');
});

test('the framework builder keeps both of two quick edits, and their spaces', async ({ page }) => {
  await page.goto('/frameworks?build=1');
  const title = page.getByLabel('Framework name');
  await title.pressSequentially('Grid ');
  await page.getByLabel(/Your stated orientation/).fill('favors wires');
  await expect(page).toHaveURL(/stance=favors/);
  await expect(page).toHaveURL(/title=Grid(&|$)/);
  await expect(title).toHaveValue('Grid ');
});
