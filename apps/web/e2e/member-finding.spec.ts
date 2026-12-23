import type { CapabilityOutput } from '@civic-ledger/core';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { formatNumber } from '../src/lib/format';

const MOBILE = { width: 390, height: 844 };
type Record = CapabilityOutput<'votes.record'>;

async function api<T>(request: APIRequestContext, name: string, input: unknown = {}): Promise<T> {
  const response = await request.get(
    `/api/v1/${name}?input=${encodeURIComponent(JSON.stringify(input))}`,
  );
  expect(response.status(), name).toBe(200);
  return (await response.json()) as T;
}

async function noOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

const finding = (page: Page) => page.locator('[data-party-finding]');

/** The headline says exactly what the capability counted, whichever way the sentence points. */
async function findingMatches(page: Page, record: Record) {
  const section = finding(page);
  const against = record.compared - record.withParty;
  await expect(section).toHaveAttribute('data-party-finding', 'compared');
  await expect(section).toHaveAttribute('data-against', String(against));
  await expect(section).toHaveAttribute('data-compared', String(record.compared));
  const counted = record.votes.filter((v) => v.same !== null);
  expect(counted).toHaveLength(record.compared);
  expect(counted.filter((v) => v.same)).toHaveLength(record.withParty);
  await expect(section.getByRole('heading', { level: 2 })).toContainText(
    formatNumber(record.compared) as string,
  );
}

test('a member page leads with how often the member left their party, as the API counts it', async ({
  page,
  request,
}) => {
  const table = await api<CapabilityOutput<'explore.table'>>(request, 'explore.table', {
    limit: 100,
  });
  let checked = 0;
  for (const row of table.rows) {
    if (checked === 3) break;
    const record = await api<Record>(request, 'votes.record', { slug: row.slug });
    if (record.rate === null) continue;
    checked += 1;
    await page.goto(`/people/${row.slug}`);
    await findingMatches(page, record);
    // Nothing on the page comes between the member's name and the finding but their identity.
    const order = await page
      .locator('main h1, main h2')
      .evaluateAll((all) => all.slice(0, 2).map((h) => h.id || h.tagName));
    expect(order[1]).toBe('finding');
  }
  expect(checked).toBe(3);
});

test('a member with no votes on file is told so, not given a zero', async ({ page, request }) => {
  const table = await api<CapabilityOutput<'explore.table'>>(request, 'explore.table', {
    limit: 100,
    filters: { scope: 'all' },
  });
  for (const row of [...table.rows].reverse()) {
    const record = await api<Record>(request, 'votes.record', { slug: row.slug });
    if (record.congress !== null) continue;
    await page.goto(`/people/${row.slug}`);
    await expect(finding(page)).toHaveAttribute('data-party-finding', 'none');
    await expect(finding(page)).toContainText('We have no votes on file for');
    await expect(page.locator('#latest')).toHaveCount(0);
    return;
  }
  throw new Error('The fictional seed must include a member with no votes');
});

test.describe('phone', () => {
  test.use({ viewport: MOBILE });

  test('the finding is on the first screen and its source is one key press away', async ({
    page,
    request,
  }) => {
    const record = await api<Record>(request, 'votes.record', { slug: 'avery-ashvale' });
    await page.goto('/people/avery-ashvale');
    await findingMatches(page, record);
    await noOverflow(page);
    const heading = await finding(page).getByRole('heading', { level: 2 }).boundingBox();
    expect((heading?.y ?? Number.NaN) + (heading?.height ?? 0)).toBeLessThan(MOBILE.height);

    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
    const mark = finding(page).getByRole('link', { name: 'Source 1', exact: true }).first();
    for (let count = 0; count < 40; count++) {
      await page.keyboard.press('Tab');
      if (await mark.evaluate((element) => element === document.activeElement)) break;
    }
    await expect(mark).toBeFocused();
    await page.keyboard.press('Enter');
    // The note sits in the closed "What this counts"; following the mark opens it.
    const note = page.locator('#finding-source-1');
    await expect(note).toBeVisible();
    await expect(note).toContainText('Retrieved');
    await expect(finding(page)).toContainText(record.definition);
    const source = record.votes.at(-1)?.provenance.sourceId;
    await note.getByRole('link', { name: 'About this source', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/sources#source-${source}$`));
    await expect(page.locator(`#source-${source}`)).toContainText('Last successful load');
  });
});

test('the methodology page answers every explainer the API publishes', async ({
  page,
  request,
}) => {
  const explainers = await api<CapabilityOutput<'explainers.list'>>(request, 'explainers.list');
  expect(explainers.items.length).toBeGreaterThan(0);
  await page.goto('/methodology');
  for (const explainer of explainers.items) {
    const shown = page.locator(`#explainer-${explainer.id}`);
    await expect(shown).toContainText(explainer.question);
    for (const answer of explainer.answer) await expect(shown).toContainText(answer);
  }
});
