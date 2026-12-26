import type { Page } from '@playwright/test';

/**
 * Serves the real ZIP code list as one made for `congress`. The site refuses a list made for
 * another Congress, so a test that relied on today's would fail the day a new one is seated.
 */
export const stampZipList = (page: Page, congress: number) =>
  page.route('**/zip-districts-by-prefix.txt', async (route) => {
    const list = await (await route.fetch()).text();
    await route.fulfill({ body: list.replace(/^\d+/, String(congress)) });
  });
