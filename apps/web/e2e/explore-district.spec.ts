import type { CapabilityOutput } from '@civic-ledger/core';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { formatCents, formatShare } from '../src/lib/format';

const MOBILE = { width: 390, height: 844 };
test.use({ viewport: MOBILE });

type Table = CapabilityOutput<'explore.table'>;

async function api<T>(request: APIRequestContext, name: string, input: unknown = {}): Promise<T> {
  const response = await request.get(
    `/api/v1/${name}?input=${encodeURIComponent(JSON.stringify(input))}`,
  );
  expect(response.status(), name).toBe(200);
  return (await response.json()) as T;
}

async function noOverflow(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  expect(page.viewportSize()).toEqual(MOBILE);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, `horizontal overflow on ${new URL(page.url()).pathname}`).toBeLessThanOrEqual(0);
}

/** Phones fold the Explore filters; open them before using a filter control. */
async function openFilters(page: Page) {
  const toggle = page.getByRole('checkbox', { name: /^Filters/ });
  if (await toggle.isChecked()) return;
  await page.locator('label.fold-label', { hasText: 'Filters' }).click();
  await expect(toggle).toBeChecked();
}

/** Observe the visible card list, never the table hidden below the md breakpoint. */
async function cardsMatch(page: Page, expected: Table) {
  expect(expected.rows.length, 'fictional state has loaded members').toBeGreaterThan(0);
  expect(expected.total, 'fictional state fits the first UI page').toBeLessThanOrEqual(25);
  const list = page.locator('main ol').filter({ has: page.locator('a[href^="/people/"]') });
  await expect(list).toBeVisible();
  const cards = list.locator(':scope > li');
  await expect(cards).toHaveCount(expected.total);
  await expect(cards.locator('a[data-member-name]')).toHaveText(
    expected.rows.map((r) => r.fullName),
  );
  for (const [index, row] of expected.rows.entries()) {
    const card = cards.nth(index);
    await expect(card.getByRole('link', { name: row.fullName, exact: true })).toBeVisible();
    // A card already opened stays open when only the filter changes.
    if (!(await card.locator('details').evaluate((d: HTMLDetailsElement) => d.open)))
      await card.locator('summary').click();
    for (const [label, value] of [
      ['Raised', formatCents(row.totalReceiptsCents, { compact: true })],
      ['From PACs', formatShare(row.pacShare)],
      ['Small donors', formatShare(row.smallDollarShare)],
    ] as const) {
      const metric = card
        .locator('details dl > div')
        .filter({ has: page.getByText(label, { exact: true }) });
      await expect(metric.locator('dd')).toHaveText(value ?? 'No data');
    }
  }
  await noOverflow(page);
}

test('Explore reads a House district with its state senators, and shows the API values in cards', async ({
  page,
  request,
}) => {
  const facets = await api<CapabilityOutput<'explore.facets'>>(request, 'explore.facets');
  const seat = facets.districts[0];
  if (!seat) throw new Error('Fictional seed must contain a House district');
  const expected = await api<Table>(request, 'explore.table', {
    filters: { state: seat.state, district: seat.district },
    limit: 100,
  });
  expect(expected.rows.some((r) => r.chamber === 'house')).toBe(true);
  expect(expected.rows.some((r) => r.chamber === 'senate')).toBe(true);
  await page.goto(`/explore?state=${seat.state}&district=${seat.district}`);
  await cardsMatch(page, expected);
  await expect(page.getByRole('list', { name: 'Active filters', exact: true })).toContainText(
    'senators',
  );

  await openFilters(page);
  await page.getByLabel('House district', { exact: true }).selectOption('');
  await expect(page).not.toHaveURL(/district=/);
  await cardsMatch(
    page,
    await api<Table>(request, 'explore.table', {
      filters: { state: seat.state },
      limit: 100,
    }),
  );

  // The fictional seed has no district 0: senators remain; no House seat is invented.
  const atLarge = await api<Table>(request, 'explore.table', {
    filters: { state: seat.state, district: 0 },
    limit: 100,
  });
  expect(atLarge.rows.some((row) => row.chamber === 'house')).toBe(false);
  await page.goto(`/explore?state=${seat.state}&district=0`);
  await expect(page.getByRole('list', { name: 'Active filters', exact: true })).toContainText(
    'at-large',
  );
  await expect(page.getByLabel('House district', { exact: true })).toContainText('no seat loaded');
  await cardsMatch(page, atLarge);

  const all = await api<Table>(request, 'explore.table', { limit: 100 });
  const missing = all.rows.find(
    (row) => row.totalReceiptsCents === null && row.state !== seat.state,
  );
  if (!missing?.state) throw new Error('Expected another fictional state with missing money data');
  await openFilters(page);
  await page.getByLabel('State', { exact: true }).selectOption(missing.state);
  await expect(page).not.toHaveURL(/district=/);
  await cardsMatch(
    page,
    await api<Table>(request, 'explore.table', {
      filters: { state: missing.state },
      limit: 100,
    }),
  );
});
