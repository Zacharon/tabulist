import { rollcall, rollcallBill } from '@civic-ledger/db';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { dispatch } from '../src/dispatch';
import { matchNames, measureText, measureWords, plainText } from '../src/search';
import { useSeededDb } from './helpers';

const NAMES: [name: string, isCurrent: boolean][] = [
  ['Alexandria Ocasio-Cortez', true],
  ['Bernard Sanders', true],
  ['Charles E. Schumer', true],
  ['Jesús G. “Chuy” García', true],
  ['Mike Lee', true],
  ['Barbara Leeds', true],
  ['Ted Cruz', true],
  ['Beto O’Rourke', false],
  ['Aaron Lee', false],
  ['Marjorie Taylor Greene', false],
];
const people = NAMES.map(([name, isCurrent]) => ({ text: plainText(name), isCurrent }));
const find = (typed: string) => {
  const { order, close } = matchNames(typed, people);
  return { names: order.map((at) => NAMES[at]?.[0]), close };
};

describe('names as people type them', () => {
  it.each([
    ['Bernie Sanders', 'Bernard Sanders'],
    ['chuck schumer', 'Charles E. Schumer'],
    ['AOC', 'Alexandria Ocasio-Cortez'],
    ['mtg', 'Marjorie Taylor Greene'],
    ['ocasio cortez', 'Alexandria Ocasio-Cortez'],
    ['Garcia', 'Jesús G. “Chuy” García'],
    ["o'rourke", 'Beto O’Rourke'],
    ['Senator Cruz', 'Ted Cruz'],
    ['cruz, ted', 'Ted Cruz'],
  ])('%s is %s, as typed', (typed, name) => {
    expect(find(typed)).toEqual({ names: [name], close: false });
  });

  it.each([
    ['bernie sandars', 'Bernard Sanders'],
    ['Shumer', 'Charles E. Schumer'],
    ['ocassio-cortes', 'Alexandria Ocasio-Cortez'],
    ['ted curz', 'Ted Cruz'],
  ])('%s is a near miss for %s, and says so', (typed, name) => {
    expect(find(typed)).toEqual({ names: [name], close: true });
  });

  it('puts people in office first, then the closest name', () => {
    expect(find('lee').names).toEqual(['Mike Lee', 'Barbara Leeds', 'Aaron Lee']);
  });

  it('does not stretch: other names, short words and empty searches find nobody', () => {
    for (const typed of ['Texas', 'zzz', 'tad', '%', '  ', 'Mike Sanders'])
      expect(find(typed), typed).toEqual({ names: [], close: false });
  });
});

describe('measures as people type them', () => {
  const text = measureText({
    title: 'To provide for reconciliation pursuant to title II of H. Con. Res. 14.',
    otherTitles: ['One Big Beautiful Bill Act'],
    bill: { billType: 'hr', number: 1 },
    policyArea: { name: 'Economics and Public Finance' },
  });
  const fits = (typed: string) =>
    measureWords(typed).every((spellings) => spellings.some((word) => text.includes(word)));

  it('reads one bill number written many ways, and not another', () => {
    for (const typed of ['HR 1', 'H.R. 1', 'hr1', 'H. R. 1']) expect(fits(typed), typed).toBe(true);
    // The title mentions H. Con. Res. 14, which is a measure of its own.
    for (const typed of ['HR 11', 'HR 14', 'S 1', 'HRES 1', 'H.Con.Res. 14'])
      expect(fits(typed), typed).toBe(false);
  });

  it('finds a title that names another measure by its own words', () => {
    for (const typed of [
      'To provide for reconciliation pursuant to title II of H. Con. Res. 14.',
      'reconciliation H. Con. Res. 14',
      'title II of H.Con.Res. 14',
      'title II of hconres14',
      'HR 1 reconciliation',
    ])
      expect(fits(typed), typed).toBe(true);
    for (const typed of ['reconciliation HR 14', 'HR 2 reconciliation'])
      expect(fits(typed), typed).toBe(false);
  });

  it('looks for the telling words, from their start', () => {
    for (const typed of ['big beautiful bill', 'the reconciliation act', 'finance', 'econ'])
      expect(fits(typed), typed).toBe(true);
    // "act" and "bill" are in most titles; "con" starts no word here but "con res".
    for (const typed of ['farm bill', 'ciliation', 'big ugly bill'])
      expect(fits(typed), typed).toBe(false);
  });
});

describe('votes.search@1 and the nominee filter', () => {
  const db = useSeededDb();
  const NOMINEE = 'Ann Example, of Ohio, to be Secretary of State';

  it('finds a bill by number and by title, counting its roll calls', async () => {
    const all = await dispatch('votes.search', { limit: 100 }, db.ctx());
    const rolls = await dispatch('votes.list', { limit: 100 }, db.ctx());
    expect(all.total).toBeGreaterThan(5);
    expect(all.items.reduce((n, m) => n + m.rollcalls, 0)).toBe(rolls.total);
    const dates = all.items.map((m) => m.latest.rollcall.voteDate);
    expect(dates).toEqual(dates.toSorted().reverse());
    for (const { bill, title } of all.items) {
      if (!bill) throw new Error('Every seeded vote is on a bill');
      const byNumber = await dispatch(
        'votes.search',
        { q: `${bill.billType}. ${bill.number}` },
        db.ctx(),
      );
      expect(byNumber.items.map((m) => m.title)).toContain(title);
      const byTitle = await dispatch('votes.search', { q: title.slice(0, 100) }, db.ctx());
      expect(byTitle.items.map((m) => m.title)).toContain(title);
    }
    expect((await dispatch('votes.search', { q: 'zebra' }, db.ctx())).items).toEqual([]);
    // Nothing to look for is not a match for everything.
    for (const q of ['?', '--'])
      expect(await dispatch('votes.search', { q }, db.ctx())).toMatchObject({
        items: [],
        total: 0,
      });
  });

  it('separates votes on nominees, by question or by description, and names them', async () => {
    const before = await dispatch('votes.list', { nominations: 'only' }, db.ctx());
    expect(before.total).toBe(0);
    const senate = await dispatch('votes.list', { chamber: 'senate', limit: 2 }, db.ctx());
    const [confirm, cloture] = senate.items.map((i) => i.rollcall);
    if (!confirm || !cloture) throw new Error('The seed has two Senate votes');
    const change = (r: typeof confirm, question: string) =>
      db
        .ctx()
        .db.update(rollcall)
        .set({ question, description: NOMINEE })
        .where(
          and(
            eq(rollcall.chamber, 'senate'),
            eq(rollcall.congress, r.congress),
            eq(rollcall.number, r.number),
          ),
        );
    await change(confirm, 'On the Nomination');
    await change(cloture, 'On the Cloture Motion');

    const [every, only, others] = await Promise.all(
      (['include', 'only', 'exclude'] as const).map((nominations) =>
        dispatch('votes.list', { nominations, limit: 100 }, db.ctx()),
      ),
    );
    expect(only?.items.map((i) => i.rollcall.number)).toEqual([confirm.number, cloture.number]);
    expect(only?.items.every((i) => i.description === NOMINEE)).toBe(true);
    expect(others?.total).toBe((every?.total ?? 0) - 2);
    expect(others?.items.some((i) => i.description === NOMINEE)).toBe(false);
  });

  it('lists a nominee after the bills, however new the vote', async () => {
    const { db: handle } = db.ctx();
    const votes = await handle
      .update(rollcall)
      .set({ voteDate: '2030-01-01', description: NOMINEE })
      .where(and(eq(rollcall.chamber, 'senate'), eq(rollcall.description, NOMINEE)))
      .returning({ id: rollcall.id });
    expect(votes, 'named by the test before this one').toHaveLength(2);
    for (const { id } of votes)
      await handle.delete(rollcallBill).where(eq(rollcallBill.rollcallId, id));
    const { items } = await dispatch('votes.search', { limit: 100 }, db.ctx());
    expect(items.at(-1)).toMatchObject({ title: NOMINEE, bill: null, rollcalls: 2 });
    expect(items[0]?.bill).not.toBeNull();
    const found = await dispatch('votes.search', { q: 'example ohio' }, db.ctx());
    expect(found.items.map((m) => m.title)).toEqual([NOMINEE]);
  });
});
