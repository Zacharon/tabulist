import { expect, test } from '@playwright/test';

/**
 * Swiss × Editorial restyle guards (DESIGN.md): every route reflows without page-level
 * horizontal scrolling, search stays usable on phones, vote meters and legends agree,
 * vote colors come from the vote tokens, and source records close a record.
 */
const ROUTES = [
  '/',
  '/state/zv',
  '/district/zv-1',
  '/explore',
  '/directory',
  '/people/avery-ashvale',
  '/people/jules-kindlewood',
  '/people/dana-dunmere',
  '/people/blair-brindlemoor',
  '/races',
  '/races?state=ZV',
  '/races/2026/zv-senate',
  '/races/2026/zz-3',
  '/races/2026/zw-3',
  '/policy',
  '/policy/health',
  '/compare?ids=avery-ashvale,blair-brindlemoor,cameron-corrowind',
  '/frameworks?f=sample-public-investment',
  '/sources',
  '/methodology',
];

// 720 is a 1440px window at 200% zoom.
for (const width of [320, 390, 720, 768, 1024, 1440]) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });
    test('no route scrolls the whole page sideways', async ({ page }) => {
      for (const route of ROUTES) {
        await page.goto(route);
        const { scroll, client } = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          client: document.documentElement.clientWidth,
        }));
        expect(scroll, `${route} at ${width}px`).toBeLessThanOrEqual(client);
      }
    });
  });
}

test.describe('smallest phone', () => {
  test.use({ viewport: { width: 320, height: 720 } });

  test('large amounts and the Compare button stay inside their column', async ({ page }) => {
    await page.goto('/people/avery-ashvale');
    const past = await page.evaluate(() => {
      const action = document.querySelector('[data-compare-action]') as HTMLElement;
      action.textContent = 'Add to comparison (2 of 4)';
      const cells = [...document.querySelectorAll<HTMLElement>('#money dl dd.num')];
      // The seed's amounts are small; the largest Senate campaigns report nine digits.
      for (const cell of cells) cell.textContent = '$119,865,831';
      return [action, ...cells].map((el) => {
        const text = document.createRange();
        text.selectNodeContents(el);
        const right = Math.max(
          el.getBoundingClientRect().right,
          text.getBoundingClientRect().right,
        );
        return right - (el.parentElement as HTMLElement).getBoundingClientRect().right;
      });
    });
    expect(past).toHaveLength(4);
    expect(Math.max(...past)).toBeLessThanOrEqual(0.5);
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('header search is visible and finds a member', async ({ page }) => {
    await page.goto('/people/avery-ashvale');
    const search = page.getByRole('searchbox', {
      name: 'Search members, states, ZIP codes and bills',
    });
    await expect(search).toBeVisible();
    await search.fill('Ashvale');
    await search.press('Enter');
    await expect(page).toHaveURL(/\/search\?q=Ashvale/);
    await expect(page.getByRole('link', { name: 'Avery Ashvale' }).first()).toBeVisible();
  });

  test('profile reads identity, then the way around, then the finding; source records close it', async ({
    page,
  }) => {
    await page.goto('/people/avery-ashvale');
    const top = async (selector: string) =>
      (await page.locator(selector).first().boundingBox())?.y ?? Number.NaN;
    const h1 = await top('h1');
    const evidence = await top('#records');
    const sections = await top('nav[aria-label="On this page"]');
    const votes = await top('#votes');
    expect(h1).toBeLessThan(sections);
    expect(sections).toBeLessThan(votes);
    expect(votes).toBeLessThan(evidence);
  });
});

test('profile source records link to real identifiers and hold the header footnotes', async ({
  page,
}) => {
  await page.goto('/people/avery-ashvale');
  const panel = page.getByRole('region', { name: 'Source records' });
  await expect(
    panel.getByRole('link', { name: 'Congressional Biographical Directory' }),
  ).toHaveAttribute('href', /bioguide\.congress\.gov/);
  // The h1 source mark resolves to a footnote inside the panel.
  const mark = page.locator('h1').getByRole('link', { name: 'Source 1' });
  const target = (await mark.getAttribute('href')) ?? '';
  await expect(panel.locator(target)).toHaveCount(1);
});

test('vote meters, legends and denominators come from the same counts', async ({ page }) => {
  await page.goto('/policy/health');
  const tallies = page.locator('[data-tally-total]');
  expect(await tallies.count()).toBeGreaterThan(0);
  for (const tally of await tallies.all()) {
    const total = Number(await tally.getAttribute('data-tally-total'));
    const counts = await tally
      .locator('[data-vote]')
      .evaluateAll((items) =>
        items.map((li) => Number(li.querySelector('.num')?.textContent?.replace(/,/g, ''))),
      );
    expect(counts).toHaveLength(4); // Yea, Nay, Present, Not voting: never merged.
    expect(counts.reduce((a, b) => a + b, 0)).toBe(total);
    const segments = tally.locator('.vote-meter > span');
    expect(await segments.count()).toBe(counts.filter((c) => c > 0).length);
    await expect(tally).toContainText(`Of ${total} recorded positions`);
  }
});

test('vote fills use the vote tokens, not party colors', async ({ page }) => {
  await page.goto('/policy/health');
  const colors = await page.evaluate(() => {
    const css = getComputedStyle(document.documentElement);
    const probe = (className: string) => {
      const el = document.querySelector(`.vote-meter > .${className}, .vote-key.${className}`);
      return el ? getComputedStyle(el).backgroundColor : null;
    };
    const rgb = (hex: string) => {
      const h = hex.trim();
      return `rgb(${[1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16)).join(', ')})`;
    };
    return {
      yea: [probe('vote-yea'), rgb(css.getPropertyValue('--vote-yea'))],
      nay: [probe('vote-nay'), rgb(css.getPropertyValue('--vote-nay'))],
      notVoting: [probe('vote-not-voting'), rgb(css.getPropertyValue('--vote-not-voting'))],
      party: [
        rgb(css.getPropertyValue('--party-dem-ink')),
        rgb(css.getPropertyValue('--party-rep-ink')),
        rgb(css.getPropertyValue('--party-dem-bg')),
        rgb(css.getPropertyValue('--party-rep-bg')),
      ],
    };
  });
  for (const key of ['yea', 'nay', 'notVoting'] as const) {
    const [actual, token] = colors[key];
    expect(actual, key).toBe(token);
    expect(colors.party, key).not.toContain(actual);
  }
});

test('every summary label and section link on a member record lands on a rendered section', async ({
  page,
}) => {
  await page.goto('/people/avery-ashvale');
  const links = page.locator(
    'dl.member-facts a[href^="#"], nav[aria-label="On this page"] a[href^="#"]',
  );
  const hrefs = await links.evaluateAll((all) => all.map((a) => a.getAttribute('href') ?? ''));
  expect(hrefs.length).toBeGreaterThan(7);
  for (const href of new Set(hrefs)) {
    await expect(page.locator(href), href).toHaveCount(1);
  }
  await page.locator('nav[aria-label="On this page"] a[href="#votes"]').click();
  await expect(page).toHaveURL(/#votes$/);
  await expect(page.locator('#votes')).toBeInViewport();
});

test('the menus on Methodology and Sources only name sections that are there', async ({ page }) => {
  for (const [path, menu] of [
    ['/methodology', 'details.disclosure a[href^="#"]'],
    ['/methodology', 'nav[aria-label="On this page"] a[href^="#"]'],
    ['/sources', 'nav[aria-label="Jump to a source"] a[href^="#"]'],
  ] as const) {
    await page.goto(path);
    const hrefs = await page
      .locator(menu)
      .evaluateAll((all) => all.map((a) => a.getAttribute('href') ?? ''));
    expect(hrefs.length, `${path} ${menu}`).toBeGreaterThan(0);
    for (const href of hrefs) await expect(page.locator(href), href).toHaveCount(1);
  }
});

test('source dates match the source details on a phone and desktop', async ({ page }) => {
  await page.goto('/sources#dates');
  const menu = page.getByRole('navigation', { name: 'Jump to a source' });
  const rows = menu.getByRole('listitem');
  const details = page.locator('[data-source]');
  expect(await details.count()).toBeGreaterThan(0);
  await expect(rows).toHaveCount(await details.count());
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const row of await rows.all()) {
      const href = await row.getByRole('link').getAttribute('href');
      const item = page.locator(href ?? '');
      for (const [index, field] of ['checked', 'covers'].entries()) {
        const date = await item
          .locator(`[data-${field}]`)
          .evaluate((el) => el.firstChild?.textContent);
        expect(date).toBeTruthy();
        await expect(row.locator(':scope > span').nth(index)).toContainText(date ?? '');
      }
    }
  }
  const first = rows.first().getByRole('link');
  const target = await first.getAttribute('href');
  await first.click();
  await expect(page.locator(target ?? '')).toBeInViewport();
});

test('a printed page is light and has nothing to press', async ({ page }) => {
  await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
  await page.goto('/people/avery-ashvale');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('form:visible, .btn:visible, .mast nav:visible')).toHaveCount(0);
});
