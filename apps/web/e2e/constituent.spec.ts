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

test('a vote the Senate changed later says so on its own page, with the record', async ({
  page,
}) => {
  let sourceTally = { yea: 80, nay: 17 };
  await page.route('**/data/v1/congress.json', async (route) => {
    const file = await (await route.fetch()).json();
    const vote = file.votes.find(
      (v: { rollcall: { chamber: string } }) => v.rollcall.chamber === 'senate',
    );
    Object.assign(vote.rollcall, {
      congress: 119,
      session: 1,
      clerkNumber: 26,
      voteDate: '2025-01-30',
      question: 'On the Nomination',
      result: 'Nomination Confirmed',
    });
    Object.assign(vote, {
      bill: null,
      description: null,
      sourceTally,
      tallyCheck: { status: 'differs_from_source', yeaDifference: -1, nayDifference: 0 },
    });
    await route.fulfill({ json: file });
  });
  await page.goto('/congress#all');
  await page.getByRole('link', { name: 'On the Nomination' }).first().click();
  await expect(page.getByText('Alex Padilla first voted Nay.')).toContainText(
    'On Feb 4, 2025 the Senate agreed to change the vote to Yea, which did not alter the outcome.',
  );
  await expect(
    page.getByRole('link', { name: 'Read it in the Congressional Record' }),
  ).toHaveAttribute(
    'href',
    'https://www.govinfo.gov/content/pkg/CREC-2025-02-04/html/CREC-2025-02-04-pt1-PgS574.htm',
  );
  // These totals are the Senate's. The source still has the ones from before the change.
  await expect(page.getByText('The Senate reports 80 yea and 17 nay.')).toBeVisible();
  // A file from before the correction still has the source's own totals.
  sourceTally = { yea: 79, nay: 18 };
  await page.reload();
  await expect(page.getByText('The source reports 79 yea and 18 nay.')).toBeVisible();
});

test('a roll call the source withdrew shows no counts, and no note about a vote that is gone', async ({
  page,
}) => {
  await page.route('**/data/v1/congress.json', async (route) => {
    const file = await (await route.fetch()).json();
    const vote = file.votes.find(
      (v: { rollcall: { chamber: string } }) => v.rollcall.chamber === 'senate',
    );
    Object.assign(vote.rollcall, {
      congress: 119,
      session: 1,
      clerkNumber: 26,
      voteDate: '2025-01-30',
      question: 'On the Nomination',
    });
    Object.assign(vote, {
      bill: null,
      description: null,
      tally: { yea: 0, nay: 0, present: 0, notVoting: 0 },
      byParty: [],
      sourceTally: { yea: 80, nay: 17 },
      tallyCheck: { status: 'differs_from_source', yeaDifference: -80, nayDifference: -17 },
    });
    for (const m of file.members)
      m.positions = `${m.positions.slice(0, vote.line)}-${m.positions.slice(vote.line + 1)}`;
    await route.fulfill({ json: file });
  });
  await page.goto('/congress#all');
  await page.getByRole('link', { name: 'On the Nomination' }).first().click();
  await expect(
    page.getByText(
      'No votes are on file for this roll call. The last count on file is 80 yea and 17 nay.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('term')).toHaveCount(0);
  await expect(page.getByText('first voted')).toHaveCount(0);
  await expect(page.getByLabel('Member name')).toHaveCount(0);
});

test('malformed currency is explained without changing the filter to twelve dollars', async ({
  page,
}) => {
  await page.goto('/payments?source=WA&minDollars=1%2C2');
  await expect(page.getByRole('alert').filter({ hasText: 'Invalid filter' })).toBeVisible();
  await page.getByRole('link', { name: 'Reset filters' }).click();
  await expect(page.getByRole('heading', { name: 'Campaign payments', exact: true })).toBeVisible();
});
