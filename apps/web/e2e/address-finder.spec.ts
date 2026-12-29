import { expect, type Page, test } from '@playwright/test';
import { stampZipList } from './support/zip-list';

/**
 * The address box: a typed address goes from the browser to the Census geocoder and nowhere
 * else. The geocoder is answered here, so these tests never touch the network. The seed's
 * states are fictional, so a real district has no page: only where the box leads is checked.
 */
const ADDRESS = '2 E Main St, Madison, WI';
const GEOCODER = /^https:\/\/geocoding\.geo\.census\.gov\//;

const box = (page: Page) => page.getByLabel('Your street address, ZIP code, or a member’s name');
const status = (page: Page) => page.locator('[data-finder-status]');

async function open(page: Page) {
  await page.goto('/');
  const form = page.locator('form[data-finder][data-ready]');
  await expect(form).toBeVisible();
  const congress = Number(await form.getAttribute('data-congress'));
  // Start on the last day of the page's Congress, even if the seed's roster lags today.
  const rollover = 1789 + 2 * congress;
  await page.clock.setFixedTime(new Date(rollover, 0, 2, 12));
  return { congress, rollover };
}

async function find(page: Page, typed: string) {
  await box(page).fill(typed);
  await page.getByRole('button', { name: 'Find my members' }).click();
}

/**
 * Answers the geocoder with one match per district, in the Congress it was asked about, and
 * records what every request carried.
 */
async function census(page: Page, geoids: string[] | null) {
  const asked: string[] = [];
  const elsewhere: string[] = [];
  page.on('request', (request) => {
    if (GEOCODER.test(request.url())) return;
    elsewhere.push(`${request.url()} ${request.postData() ?? ''}`);
  });
  await page.route(GEOCODER, async (route) => {
    asked.push(route.request().url());
    if (!geoids) return route.abort();
    const layer = new URL(route.request().url()).searchParams.get('layers') ?? '';
    const addressMatches = geoids.map((GEOID) => ({ geographies: { [layer]: [{ GEOID }] } }));
    await route.fulfill({
      contentType: 'text/javascript',
      body: `answer(${JSON.stringify({ result: { addressMatches } })})`,
    });
  });
  return { asked, elsewhere };
}

test('an address leads to its district, and only the Census Bureau is told the address', async ({
  page,
}) => {
  const { asked, elsewhere } = await census(page, ['5502']);
  await open(page);
  // Without a name the field can never be put in a URL, even if the script were lost.
  await expect(box(page)).not.toHaveAttribute('name');
  await expect(page.locator('form[data-finder]')).toContainText(
    'Your address goes from your browser straight to the U.S. Census Bureau',
  );
  const congress = await page.locator('form[data-finder]').getAttribute('data-congress');
  await find(page, ADDRESS);
  await expect(page).toHaveURL(/\/district\/wi-2$/);
  expect(asked).toHaveLength(1);
  const { searchParams } = new URL(asked[0] as string);
  expect(searchParams.get('address')).toBe(ADDRESS);
  expect(searchParams.get('layers')).toBe(`${congress}th Congressional Districts`);
  expect(elsewhere.length).toBeGreaterThan(0);
  for (const request of elsewhere) expect(decodeURIComponent(request)).not.toMatch(/Main.St/i);
  await page.goBack();
  await expect(box(page)).toHaveValue('');
});

test('an unknown address, a silent service and an empty box are explained in place', async ({
  page,
}) => {
  await census(page, []);
  await open(page);
  await find(page, '');
  await expect(status(page)).toContainText('Type your street address, such as');
  await expect(box(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(box(page)).toBeFocused();
  await find(page, '99999 Nowhere Rd, Madison, WI');
  await expect(status(page)).toContainText('The Census Bureau does not know that address');
  await expect(page).toHaveURL(/\/$/);

  await page.unroute(GEOCODER);
  await census(page, null);
  await find(page, ADDRESS);
  await expect(status(page)).toContainText('did not answer');
  await expect(box(page)).toHaveValue(ADDRESS);
});

test('a split ZIP code offers its districts, and the ZIP code is never sent', async ({ page }) => {
  const { asked, elsewhere } = await census(page, ['5502']);
  const { congress } = await open(page);
  await stampZipList(page, congress);
  await find(page, '53543');
  await expect(status(page)).toContainText('ZIP code 53543 is split between 2 House districts');
  const choices = status(page).getByRole('link');
  await expect(choices).toHaveCount(2);
  expect(await choices.evaluateAll((all) => all.map((a) => a.getAttribute('href')))).toEqual([
    '/district/wi-2',
    '/district/wi-3',
  ]);
  // A state with one House seat has no district to choose.
  await find(page, '99501');
  await expect(page).toHaveURL(/\/state\/ak$/);
  expect(asked).toEqual([]);
  expect(elsewhere.filter((r) => /53543|99501/.test(r))).toEqual([]);
});

test('an open page stops matching districts when the next Congress begins', async ({ page }) => {
  const { asked, elsewhere } = await census(page, ['5502']);
  const { congress, rollover } = await open(page);
  await stampZipList(page, congress);
  await find(page, '53543');
  await expect(status(page)).toContainText('is split between');

  await page.clock.setFixedTime(new Date(rollover, 0, 3, 12));
  for (const typed of ['53703', ADDRESS]) {
    await find(page, typed);
    await expect(status(page)).toContainText('different Congress. Type your state');
    await expect(status(page).getByRole('link')).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
  }
  expect(asked).toEqual([]);
  expect(elsewhere.filter((r) => /53703|Main.St/i.test(decodeURIComponent(r)))).toEqual([]);
  await find(page, 'Wisconsin');
  await expect(page).toHaveURL(/\/state\/wi$/);
});

test('a member’s name opens the member, and a near miss asks first', async ({ page }) => {
  const { asked, elsewhere } = await census(page, ['5502']);
  await open(page);
  await find(page, 'Avery Ashvael');
  await expect(status(page)).toContainText('Did you mean');
  await expect(status(page).getByRole('link', { name: 'Avery Ashvale' })).toHaveAttribute(
    'href',
    '/people/avery-ashvale',
  );
  await find(page, 'Avery Ashvale');
  await expect(page).toHaveURL(/\/people\/avery-ashvale$/);
  expect(asked).toEqual([]);
  expect(elsewhere.filter((r) => /Ashvael/i.test(r))).toEqual([]);
});

test('the masthead search keeps a ZIP code and an address out of the page address', async ({
  page,
}) => {
  // This box goes by the visitor's own clock.
  await page.clock.setFixedTime('2026-12-26T12:00:00Z');
  await stampZipList(page, 119);
  await page.goto('/races');
  await expect(page.locator('form[data-site-search][data-ready]')).toBeVisible();
  const search = page.getByRole('searchbox', {
    name: 'Search members, states, ZIP codes and bills',
  });
  const asked: string[] = [];
  page.on('request', (request) => asked.push(decodeURIComponent(request.url())));
  for (const typed of [ADDRESS, `Apt 4, ${ADDRESS} 53703`]) {
    await search.fill(typed);
    await search.press('Enter');
    await expect(page.locator('[data-search-status]')).toContainText('the box on the home page');
    await expect(page).toHaveURL(/\/races$/);
  }
  await search.fill('PO Box 12, Madison, WI 53703');
  await search.press('Enter');
  await expect(page.locator('[data-search-status]')).toContainText('five-digit ZIP code');
  expect(asked.filter((url) => /Main.St|Box.12/i.test(url))).toEqual([]);
  await search.fill('53703');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/district\/wi-2$/);
});

test('text held back as an address is sent nowhere until the visitor asks to search for it', async ({
  page,
}) => {
  const asked: string[] = [];
  page.on('request', (request) =>
    asked.push(decodeURIComponent(`${request.url()} ${request.postData() ?? ''}`)),
  );
  await page.goto('/races');
  await expect(page.locator('form[data-site-search][data-ready]')).toBeVisible();
  const search = page.getByRole('searchbox', {
    name: 'Search members, states, ZIP codes and bills',
  });
  await search.fill('Zebra Street, small business');
  await search.press('Enter');
  const anyway = page.getByRole('button', { name: 'Not an address? Search for it' });
  await anyway.hover();
  await anyway.focus();
  await page.waitForLoadState('networkidle');
  expect(asked.filter((request) => /zebra/i.test(request))).toEqual([]);
  await anyway.click();
  await expect(page).toHaveURL(/\/search\?q=Zebra.*&anyway=1$/);
  await expect(page.locator('main')).toContainText(
    'Nothing here fits “Zebra Street, small business”',
  );
});

test('without scripts the box says so and the states still lead to every member', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  try {
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('form[data-finder] noscript p')).toBeVisible();
    await page.locator('a.state-tile[href="/state/zv"]').click();
    await expect(page).toHaveURL(/\/state\/zv$/);
    const members = page.locator('main a[href^="/people/"]');
    expect(await members.count()).toBeGreaterThanOrEqual(3);
  } finally {
    await context.close();
  }
});
