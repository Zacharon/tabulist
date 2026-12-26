// Run with CONGRESS_FILE set to the congress.json produced by a real static build.
// No network, no live API. Exercise the shipped browser bundle against the same snapshot.
import assert from 'node:assert/strict';
import { globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { tsImport } from 'tsx/esm/api';

const require = createRequire(new URL('../../apps/web/package.json', import.meta.url));
const { chromium } = require('@playwright/test');
const { bundleClient } = await tsImport('../static/client-bundle.ts', import.meta.url);

test('local snapshot: find, save, inspect a bill and a vote, compare, forget and explore money', async (t) => {
  const file = process.env.CONGRESS_FILE;
  assert.ok(file, 'Set CONGRESS_FILE to data/v1/congress.json');
  const body = readFileSync(file, 'utf8');
  const { votes, members } = JSON.parse(body);
  const css = globSync('apps/web/.next/static/**/*.css')
    .map((path) => readFileSync(path, 'utf8'))
    .join('\n');
  const latest = votes[0].rollcall.voteDate;
  const dir = mkdtempSync(join(tmpdir(), 'tabulist-flow-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  await bundleClient(dir);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 375, height: 800 } });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(latest + 'T18:00:00Z'));
  page.setDefaultTimeout(30000);
  const errors = [],
    requests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.context().route('**/*', async (route) => {
    const url = new URL(route.request().url());
    requests.push(url.href);
    const path = url.pathname;
    if (url.origin !== 'https://tabulist.test') return route.abort();
    if (path === '/data/v1/congress.json')
      return route.fulfill({ body, contentType: 'application/json' });
    if (path === '/zip-districts-by-prefix.txt')
      return route.fulfill({ path: 'apps/web/public/zip-districts-by-prefix.txt' });
    if (/^\/_static\/(chunks\/)?[a-z0-9_-]+\.js$/i.test(path))
      return route.fulfill({
        path: join(dir, path.slice(9)),
        contentType: 'application/javascript',
      });
    if (path === '/congress' || path === '/payments')
      return route.fulfill({
        contentType: 'text/html',
        body: `<style>${css}</style><main id="main"></main><script type="module" src="/_static/client.js"></script>`,
      });
    return route.abort();
  });
  const checkWidth = async (label) => {
    if (css)
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        label + ' overflows',
      );
    if (process.env.TABULIST_PROOF_DIR)
      await page.screenshot({ path: join(process.env.TABULIST_PROOF_DIR, label + '.png') });
  };
  const button = (name) => page.getByRole('button', { name, exact: true });
  const link = (name) => page.getByRole('link', { name, exact: true });
  try {
    await page.goto('https://tabulist.test/congress');
    const zip = page.getByLabel('Your ZIP code');
    await zip.fill('60614');
    await zip.press('Enter');
    await button('Illinois, District 5').waitFor();
    await button('Illinois, District 7').waitFor();
    assert.equal(await button('Save on this device').count(), 0);
    await zip.fill('53703');
    await zip.press('Enter');
    await button('Save on this device').click();
    await checkWidth('weekly');
    const saved = () => page.evaluate(() => localStorage.getItem('tabulist:delegation:v1'));
    const { slugs, congress } = JSON.parse(await saved());
    assert.equal(congress, JSON.parse(body).congress);
    assert.equal(slugs.length, 3);
    assert.ok(slugs.every((slug) => members.some((m) => m.slug === slug && m.state === 'WI')));
    await page.reload();
    await button('Forget saved members').waitFor();
    await page.locator('a[href^="/congress#vote-"]').first().click();
    await page.getByLabel('Member name').waitFor();
    await checkWidth('roll-call');
    await page.getByLabel('Member name').fill('zzzzzz');
    await page.getByText(/^0 of .* shown/).waitFor();
    await link('All votes').click();
    const input = page.getByLabel('Filter votes');
    await input.fill('H.R. 1');
    const expected = votes.filter((v) => v.bill?.billType === 'hr' && v.bill.number === 1);
    if (expected.length) {
      await page
        .getByText(new RegExp('^' + expected.length + ' roll call'))
        .first()
        .waitFor();
    }
    await input.fill('');
    await page.locator('a[href^="/congress#bill-"]:visible').first().click();
    await page.getByText('Recorded votes on this measure').waitFor();
    await page.locator('article a[href^="/congress#vote-"]').first().click();
    await page.getByLabel('Member name').waitFor();
    await link('Take the quiz').click();
    await button('Yea').waitFor();
    await checkWidth('quiz');
    await page.evaluate(() => {
      window.location.hash = 'main';
    });
    await page.waitForFunction(() => window.location.hash === '#main');
    for (let i = 0; i < 10; i++) await button(i === 3 ? 'Skip' : 'Yea').click();
    await page.getByText('How often your votes matched').waitFor();
    assert.equal(await page.locator('dl dd').count(), 3);
    await button('Start over').click();
    await page.getByText('Vote 1 of 10').waitFor();
    await page.clock.setFixedTime(new Date('2027-01-04T18:00:00Z'));
    await page.reload();
    await page.getByLabel('Your ZIP code').fill('53703');
    await button('Find my members').click();
    await page.getByText('Your members of Congress', { exact: true }).waitFor();
    await button('Forget saved members').click();
    assert.equal(await saved(), null);
    assert.ok(!requests.some((url) => url.includes('53703') || url.includes('60614')));
    await page.clock.setFixedTime(new Date(latest + 'T18:00:00Z'));
    await page.reload();
    await zip.fill('53703');
    await button('Find my members').click();
    await button('Save on this device').press('Enter');
    await button('Forget saved members').waitFor();
    const other = await page.context().newPage();
    await other.goto('https://tabulist.test/congress');
    await other.getByRole('button', { name: 'Forget saved members' }).press('Enter');
    await page.getByText('Saved members were cleared in another tab.').waitFor();
    await zip.waitFor();
    assert.equal(await saved(), null);
    await other.close();
    await page.goto('https://tabulist.test/payments?source=WA&month=2026-11');
    await page.locator('li a[href^="https:"]').first().waitFor();
    assert.equal(await page.locator('select[name="source"]').inputValue(), 'WA');
    await link('Madison filings').waitFor();
    await checkWidth('payments');
    await page.goto('https://tabulist.test/payments?source=WA&amountSign=negative&sort=amount_asc');
    await page.getByText('Negative adjustment', { exact: true }).first().waitFor();
    assert.equal(await page.locator('select[name="sort"]').inputValue(), 'amount_asc');
    await page.goto('https://tabulist.test/payments?source=WA&month=2026-11&offset=4593');
    await link('First page of these results').waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(), /0 matching entries/);
    await page.goto('https://tabulist.test/payments?source=WA&minDollars=1%2C2');
    await page.getByRole('alert').getByText('Invalid filter:').waitFor();
    await page.goto('https://tabulist.test/payments?source=FEC');
    await page.getByText(/Individual federal filings are unavailable/).waitFor();
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(
      errors,
      requests.slice(-6),
      (await page.locator('body').innerText()).slice(0, 800),
    );
    throw e;
  }
});
