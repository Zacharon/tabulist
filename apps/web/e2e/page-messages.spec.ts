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

/** Longer than either form waits before it writes what was typed to the URL. */
const TYPING_WAIT = 900;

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
  await expect(status).toContainText(
    `Only some of the ${many.total.toLocaleString('en-US')} matches are listed.`,
  );
});

test('Compare does not count someone who is not on file as chosen', async ({ page }) => {
  await page.goto('/compare?ids=nobody-here');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'A member in this link was not found',
  );
  await expect(page.getByText(/of 4 chosen/)).toHaveCount(0);
  await page.getByLabel('Add a member').fill('Dunmere');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page).toHaveURL(/ids=dana-dunmere$/);
});

test('Compare keeps valid choices and drops unknown members from a shared link', async ({
  page,
}) => {
  const main = page.getByRole('main');
  await page.goto('/compare?ids=missing-one,dana-dunmere,missing-two,nobody-here');
  await expect(main.getByRole('alert')).toContainText('missing-one');
  await expect(main.getByText('Add a member (1 of 4 chosen)')).toBeVisible();
  await expect(main.getByText(/Dana Dunmere is chosen/)).toBeVisible();
  await main.getByLabel('Add a member').fill('Wren Willowmere');
  await main.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page).toHaveURL(/ids=dana-dunmere,wren-willowmere$/);

  await page.goto('/compare?ids=dana-dunmere,nobody-here,wren-willowmere');
  await expect(main.getByRole('alert')).toContainText('nobody-here');
  await expect(main.getByText('Add a member (2 of 4 chosen)')).toBeVisible();
  await expect(main.getByRole('table', { name: /Side-by-side comparison/ })).toBeVisible();
  await expect(main.locator('input[name=ids]')).toHaveValue('dana-dunmere,wren-willowmere');
});

test('Compare lets the reader choose when a match is already in the list', async ({ page }) => {
  const status = page.getByRole('main').getByRole('status');
  await page.goto('/compare?ids=wren-willowmere&add=Wren');
  await expect(status).toContainText('Wren Willowmere is already chosen.');
  await status.getByRole('link', { name: /Philippa Wrenfield/ }).click();
  await expect(page).toHaveURL(/ids=wren-willowmere,philippa-wrenfield$/);
});

test('Compare labels a misspelling even if the closest match is already chosen', async ({
  page,
}) => {
  const status = page.getByRole('main').getByRole('status');
  await page.goto('/compare?ids=dana-dunmere&add=Dunmera');
  await expect(status).toContainText('Nobody is named “Dunmera”.');
  await expect(status).toContainText('Dana Dunmere is already chosen.');
});

test('a member page keeps its votes when an address asks past them', async ({ page }) => {
  const { rows } = await ask(page, 'explore.table', { filters: { chamber: 'house' }, limit: 1 });
  const slug = rows[0]?.slug;
  // A representative votes on no nominee, so the usual list answers.
  await page.goto(`/people/${slug}?nominees=1`);
  await expect(page.locator('#votes [data-rollcall]').first()).toBeVisible();
  await page.goto(`/people/${slug}?vpage=10002`);
  await expect(page.locator('#votes')).toContainText('so this page is empty');
  await expect(page.getByRole('navigation', { name: 'Vote pages' })).toHaveCount(0);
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
  await page.waitForTimeout(TYPING_WAIT);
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

test('a name still being typed in Explore does not undo Back or a link', async ({ page }) => {
  await page.goto('/explore');
  const name = page.getByLabel('Name', { exact: true });
  await name.pressSequentially('avery');
  await expect(page).toHaveURL(/q=avery/);
  await name.fill('dana');
  await page.goBack();
  await page.waitForTimeout(TYPING_WAIT);
  await expect(page).toHaveURL(/\/explore$/);
  await expect(name).toHaveValue('');

  // Another filter is not a move: the name and the chamber both count.
  await name.fill('dana');
  await page.getByText('Senate', { exact: true }).first().click();
  await expect(page).toHaveURL(/q=dana/);
  await expect(page).toHaveURL(/chamber=senate/);

  await name.fill('avery');
  await page.getByRole('main').locator('a[href^="/people/"]:visible').first().click();
  await expect(page).toHaveURL(/\/people\/[^?]+$/);
  await page.waitForTimeout(TYPING_WAIT);
  await expect(page).toHaveURL(/\/people\/[^?]+$/);
});

test('an edit still waiting in the framework builder does not undo the next choice', async ({
  page,
}) => {
  await page.goto('/frameworks?build=1');
  const title = page.getByLabel('Framework name');
  await title.fill('Mine');
  await expect(page).toHaveURL(/title=Mine/);
  await title.fill('Too late');
  await page
    .getByRole('link', { name: /^Edit a copy of/ })
    .first()
    .click();
  await page.waitForTimeout(TYPING_WAIT);
  await expect(page).toHaveURL(/title=Copy(\+|%20)of/);
  await expect(title).toHaveValue(/^Copy of /);
});
