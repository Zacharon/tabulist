import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHANGED_VOTES, type ChangedVote, dispatchByName } from '@civic-ledger/core';
import type { DbHandle } from '@civic-ledger/db';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FIXTURES, freshDb, ingestFixture, rows, testRuntime } from './helpers';

/**
 * On January 30, 2025 Senator Padilla voted nay on Senate roll call 26 by mistake. The Senate let
 * him change it on February 4 and now records 80 to 17. Voteview still lists 79 to 18. The Voteview
 * lines below are its own, as downloaded on December 30, 2026, cut to three senators.
 */
const PADILLA = {
  id: { bioguide: 'P000145', lis: 'S413' },
  name: { first: 'Alejandro', nickname: 'Alex', last: 'Padilla', official_full: 'Alex Padilla' },
  bio: { gender: 'M', birthday: '1973-03-22' },
  terms: [
    {
      type: 'sen',
      start: '2023-01-03',
      end: '2029-01-03',
      state: 'CA',
      class: 3,
      party: 'Democrat',
    },
  ],
};
const MEMBER =
  '119,Senate,42104,71,0,CA,100,,,"PADILLA, Alejandro (Alex)",P000145,1973.0,,-0.443,-0.244,-70.82491,0.92874,958,44,,-0.515,-0.129';
const rollcallLine = (yea: number, nay: number) =>
  `119,Senate,26,2025-01-30,1,26,1/2,${yea},${nay},-0.096,-0.995,-0.195,-0.414,-24.404,PN113,Nomination Confirmed,"Douglas Burgum, of North Dakota, to be Secretary of the Interior",On the Nomination,`;
/** The Senate starts again at 1 each session, so the same Congress has another roll call 26. */
const OTHER_26 =
  '119,Senate,685,2026-02-04,2,26,1/2,58,39,-0.21,0.304,-0.289,-0.066,-16.692,PN72612,Nomination Confirmed,"Aaron Christian Peterson, of Alaska, to be United States District Judge for the District of Alaska",On the Nomination,';
/** The next vote that day, also Voteview's own line. Senator Padilla voted nay on it and meant it. */
const NEXT_VOTE =
  '119,Senate,27,2025-01-30,1,27,1/2,62,35,-0.122,-0.992,-0.545,-0.39,-15.441,PN1115,Cloture Motion Agreed to,"Christopher Wright, of Colorado, to be Secretary of Energy",On the Cloture Motion,';
const NAY = 6;
const YEA = 1;

let handle: DbHandle;
beforeEach(async () => {
  handle = await freshDb();
});
afterEach(() => handle.close());

async function legislators() {
  const dir = await mkdtemp(join(tmpdir(), 'civic-changed-votes-people-'));
  for (const name of ['legislators-current.json', 'legislators-historical.json']) {
    const people = JSON.parse(
      await readFile(join(FIXTURES, 'congress-legislators', name), 'utf8'),
    ) as unknown[];
    if (name === 'legislators-current.json') people.push(PADILLA);
    await writeFile(join(dir, name), JSON.stringify(people));
  }
  return dir;
}

/** The committed fixture plus roll call 26, as Voteview would list it with these numbers. */
async function voteview(
  yea: number,
  nay: number,
  cast: number,
  rollcalls = [rollcallLine(yea, nay), NEXT_VOTE],
) {
  const dir = await mkdtemp(join(tmpdir(), 'civic-changed-votes-'));
  const extra = {
    members: [MEMBER],
    rollcalls: [OTHER_26, ...rollcalls],
    votes: [
      '119,Senate,685,42104,6,97.1',
      `119,Senate,26,42104,${cast},62.8`,
      '119,Senate,26,39310,6,99.9',
      '119,Senate,27,42104,6,99.0',
    ],
  };
  for (const [name, lines] of Object.entries(extra)) {
    const file = `HS119_${name}.csv`;
    const fixture = (await readFile(join(FIXTURES, 'voteview', file), 'utf8')).trimEnd();
    await writeFile(join(dir, file), `${[fixture, ...lines].join('\n')}\n`);
  }
  return dir;
}

async function load(yea: number, nay: number, cast: number) {
  const rt = await testRuntime(handle);
  const people = await ingestFixture(rt, 'congress-legislators', await legislators());
  expect(people.status, people.error ?? '').toBe('succeeded');
  const receipt = await ingestFixture(rt, 'voteview', await voteview(yea, nay, cast));
  expect(receipt.status, receipt.error ?? '').toBe('succeeded');
  return { rt, receipt };
}

const stored = async () => {
  const [row] = await rows<{ position: string; key: string; yea: number; nay: number }>(
    handle.db,
    sql`select vp.position::text as position, vp.source_key as key, r.yea_count as yea, r.nay_count as nay
      from vote_position vp
      join rollcall r on r.id = vp.rollcall_id
      join person_identifier pi on pi.person_id = vp.person_id and pi.scheme = 'bioguide'
      where r.congress = 119 and r.chamber = 'senate' and r.number = 26 and pi.value = 'P000145'`,
  );
  return row;
};

describe('votes changed after the roll call', () => {
  it('shows the vote the Senate records now, not the one Voteview still lists', async () => {
    const { receipt } = await load(79, 18, NAY);
    expect(await stored()).toMatchObject({ position: 'yea', yea: 80, nay: 17 });
    expect(receipt.counts).toMatchObject({
      votes_changed_after_roll_call: 1,
      votes_changed_already_in_source: 0,
    });

    // What the pages and the public data are built from.
    const list = (await dispatchByName(
      'votes.list',
      { slug: 'alex-padilla-p000145', congress: 119 },
      { db: handle.db },
    )) as { items: { position: string; sourceTally: { yea: number; nay: number } }[] };
    expect(list.items.map((v) => [v.position, v.sourceTally.yea, v.sourceTally.nay])).toEqual([
      ['nay', 58, 39],
      ['nay', 62, 35],
      ['yea', 80, 17],
    ]);
  });

  it('changes the vote of the right session only', async () => {
    await load(79, 18, NAY);
    const other = await rows<{ position: string; key: string }>(
      handle.db,
      sql`select vp.position::text as position, vp.source_key as key from vote_position vp
        join rollcall r on r.id = vp.rollcall_id where r.session = 2 and r.clerk_number = 26`,
    );
    expect(other).toEqual([{ position: 'nay', key: '119S685:42104' }]);
  });

  it('marks the row, so nobody takes the position for Voteview’s own', async () => {
    await load(79, 18, NAY);
    expect((await stored())?.key).toBe('119S26:42104+changed:2025-02-04');
  });

  it('leaves the other votes on that roll call alone', async () => {
    await load(79, 18, NAY);
    const others = await rows<{ position: string; key: string }>(
      handle.db,
      sql`select position::text as position, source_key as key from vote_position where source_key like '119S26:39310%'`,
    );
    expect(others).toEqual([{ position: 'nay', key: '119S26:39310' }]);
  });

  it('does not count the change twice when the congress is loaded again', async () => {
    const { rt } = await load(79, 18, NAY);
    // Any difference makes it a new snapshot. An identical one would be skipped.
    const again = await voteview(79, 18, NAY);
    const votes = join(again, 'HS119_votes.csv');
    await writeFile(votes, (await readFile(votes, 'utf8')).replace('42104,6,62.8', '42104,6,62.9'));
    const receipt = await ingestFixture(rt, 'voteview', again);
    expect(receipt.status, receipt.error ?? '').toBe('succeeded');
    expect(await stored()).toMatchObject({ position: 'yea', yea: 80, nay: 17 });
  });

  // Voteview may correct the vote, the totals, both or neither.
  it.each([
    { cast: NAY, yea: 79, nay: 18, changed: 1, key: '119S26:42104+changed:2025-02-04' },
    { cast: NAY, yea: 80, nay: 17, changed: 1, key: '119S26:42104+changed:2025-02-04' },
    { cast: YEA, yea: 79, nay: 18, changed: 1, key: '119S26:42104' },
    { cast: YEA, yea: 80, nay: 17, changed: 0, key: '119S26:42104' },
  ])('ends at yea, 80 to 17 when Voteview lists $cast, $yea to $nay', async (source) => {
    const { receipt } = await load(source.yea, source.nay, source.cast);
    expect(await stored()).toEqual({ position: 'yea', key: source.key, yea: 80, nay: 17 });
    expect(receipt.counts).toMatchObject({
      votes_changed_after_roll_call: source.changed,
      votes_changed_already_in_source: 1 - source.changed,
    });
  });

  it.each([
    ['totals nobody recorded', 78, 18, undefined, /roll call 26, .* listed as 78 to 18 /],
    [
      'the number of another vote',
      79,
      18,
      [rollcallLine(79, 18).replace(',1,26,', ',1,27,'), NEXT_VOTE.replace(',1,27,', ',1,26,')],
      /roll call 26, .* listed as 62 to 35 /,
    ],
    [
      'two votes with one number',
      79,
      18,
      [rollcallLine(79, 18), NEXT_VOTE.replace(',1,27,', ',1,26,')],
      /Senate session 1 roll call 26 is both 26 and 27 in HS119_rollcalls\.csv/,
    ],
  ])('refuses %s and keeps what was on file', async (_, yea, nay, rollcalls, message) => {
    const { rt } = await load(79, 18, NAY);
    const receipt = await ingestFixture(rt, 'voteview', await voteview(yea, nay, NAY, rollcalls));
    expect(receipt.status).toBe('failed');
    expect(receipt.error).toMatch(message);
    expect(await stored()).toMatchObject({ position: 'yea', yea: 80, nay: 17 });
  });

  // Whichever row came last used to win, so a wrong one passed in one order and was refused in the other.
  const row = rollcallLine(79, 18);
  it.each([
    ['the same row twice', row],
    ['another day', row.replace('2025-01-30', '2025-12-20')],
    ['other totals', rollcallLine(111, 18)],
    ['another number of the Senate', row.replace(',1,26,', ',1,826,')],
    ['another result', row.replace('Nomination Confirmed', 'Nomination Rejected')],
  ])('refuses two rows for one roll call, in either order: %s', async (_, other) => {
    const { rt } = await load(79, 18, NAY);
    for (const lines of [
      [row, other, NEXT_VOTE],
      [other, row, NEXT_VOTE],
      [row, NEXT_VOTE, other],
    ]) {
      const receipt = await ingestFixture(rt, 'voteview', await voteview(79, 18, NAY, lines));
      expect(receipt.status).toBe('failed');
      expect(receipt.error).toMatch(/Senate 26 has two rows in HS119_rollcalls\.csv/);
      expect(await stored()).toMatchObject({ position: 'yea', yea: 80, nay: 17 });
    }
  });

  it('says so when the source does not have the roll call', async () => {
    const rt = await testRuntime(handle);
    await ingestFixture(rt, 'congress-legislators');
    const receipt = await ingestFixture(rt, 'voteview');
    expect(receipt.status, receipt.error ?? '').toBe('succeeded');
    expect(receipt.counts.votes_changed_not_found).toBe(
      CHANGED_VOTES.filter((v) => v.congress === 119).length,
    );
  });
});

/** The senator and the roll call of every listed change, Voteview's own lines of December 30, 2026. */
const SOURCE: Record<string, { member: string; rollcall: string }> = {
  P000145: { member: MEMBER, rollcall: rollcallLine(79, 18) },
  B001267: {
    member:
      '119,Senate,40910,62,0,CO,100,,,"BENNET, Michael F.",B001267,1964.0,,-0.247,-0.19,-107.26017,0.88835,906,47,,-0.311,-0.256',
    rollcall:
      '119,Senate,89,2025-02-24,1,89,1/2,55,42,-0.156,-0.194,-0.342,-0.004,-11.188,PN1117,Cloture Motion Agreed to,"Jamieson Greer, of Maryland, to be United States Trade Representative, with the rank of Ambassador",On the Cloture Motion,',
  },
  A000382: {
    member:
      '119,Senate,42500,52,0,MD,100,,,"ALSOBROOKS, Angela Deneece",A000382,1971.0,,-0.459,0.032,-68.44311,0.93214,974,26,,-0.456,0.039',
    rollcall:
      '119,Senate,114,2025-03-11,1,114,1/2,77,19,-0.025,-0.99,-0.109,-0.332,-33.389,PN1241,Cloture Motion Agreed to,"Abigail Slater, of the District of Columbia, to be an Assistant Attorney General",On the Cloture Motion,',
  },
};
const CAST = { yea: 1, nay: 6, present: 7, 'not voting': 9, 'not a member': 0 };

/** One listed roll call as the source might give it. `cast: null` leaves the senator's row out. */
async function sourceWith(
  change: ChangedVote,
  given: { date: string; clerkNumber: number; yea: number; nay: number; cast: number | null },
  voteviewNumber?: string,
) {
  const lines = SOURCE[change.bioguide];
  if (!lines) throw new Error(`add Voteview's lines for ${change.name}`);
  const { member, rollcall } = lines;
  const icpsr = member.split(',')[2];
  const [congress, chamber, listed, , session, , majority, , , ...rest] = rollcall.split(',');
  const { date, clerkNumber, yea, nay, cast } = given;
  const number = voteviewNumber ?? listed;
  const roll = [congress, chamber, number, date, session, clerkNumber, majority, yea, nay, ...rest];
  const dir = await mkdtemp(join(tmpdir(), 'civic-changed-votes-'));
  const extra = {
    members: [member],
    rollcalls: [roll.join(',')],
    votes: [
      `119,Senate,${number},39310,6,99.9`,
      ...(cast === null ? [] : [`119,Senate,${number},${icpsr},${cast},62.8`]),
    ],
  };
  for (const [name, added] of Object.entries(extra)) {
    const file = `HS119_${name}.csv`;
    const fixture = (await readFile(join(FIXTURES, 'voteview', file), 'utf8')).trimEnd();
    await writeFile(join(dir, file), `${[fixture, ...added].join('\n')}\n`);
  }
  return dir;
}

describe.each(CHANGED_VOTES)('$name, $chamber roll call $clerkNumber', (change) => {
  const { votedOn, clerkNumber, yea, nay } = change;
  const moved = change.to === 'yea' ? 1 : -1;
  const first = { yea: yea - moved, nay: nay + moved };
  const onFile = async () =>
    (
      await rows<{ position: string; yea: number; nay: number }>(
        handle.db,
        sql`select vp.position::text as position, r.yea_count as yea, r.nay_count as nay
          from vote_position vp
          join rollcall r on r.id = vp.rollcall_id
          join person_identifier pi on pi.person_id = vp.person_id and pi.scheme = 'bioguide'
          where r.congress = ${change.congress} and r.chamber = ${change.chamber}
            and r.session = ${change.session} and r.clerk_number = ${clerkNumber}
            and pi.value = ${change.bioguide}`,
      )
    )[0];

  async function people() {
    const dir = await legislators();
    const file = join(dir, 'legislators-current.json');
    const listed = JSON.parse(await readFile(file, 'utf8')) as { id: { bioguide: string } }[];
    if (!listed.some((p) => p.id.bioguide === change.bioguide)) {
      listed.push({ ...PADILLA, id: { bioguide: change.bioguide, lis: 'S999' } } as never);
      await writeFile(file, JSON.stringify(listed));
    }
    const rt = await testRuntime(handle);
    const receipt = await ingestFixture(rt, 'congress-legislators', dir);
    expect(receipt.status, receipt.error ?? '').toBe('succeeded');
    return rt;
  }

  /** Every day, total and position the source might give, with the complaints each must cause. */
  const totals = [
    { ...first, known: true },
    { yea, nay, known: true },
    { yea: yea + moved, nay: nay - moved, known: false },
    { yea: 3, nay: 4, known: false },
  ];
  const casts = [...Object.entries(CAST), ['missing', null] as const];
  const cases = [votedOn, '2025-12-15'].flatMap((date) =>
    totals.flatMap(({ known, ...total }) =>
      casts.map(([word, cast]) => ({
        given: `${date}, ${total.yea} to ${total.nay}, ${word}`,
        source: { date, clerkNumber, ...total, cast },
        already: word === change.to && total.yea === yea,
        problems: [
          ...(date === votedOn ? [] : [`is dated ${date} and not ${votedOn}`]),
          ...(known ? [] : [`is listed as ${total.yea} to ${total.nay} and not as `]),
          ...(['yea', 'nay'].includes(word) ? [] : [`has no yea or nay from ${change.name}`]),
        ],
      })),
    ),
  );
  const good = cases.filter((c) => c.problems.length === 0);
  const bad = cases.filter((c) => c.problems.length > 0);

  it('is applied as first cast or as corrected, and any other source stops the run', async () => {
    expect([good.length, bad.length]).toEqual([4, 44]);
    const rt = await people();
    const right = { position: change.to, yea, nay };
    for (const { given, source, already } of good) {
      const receipt = await ingestFixture(rt, 'voteview', await sourceWith(change, source));
      expect(receipt.status, `${given}: ${receipt.error}`).toBe('succeeded');
      expect(receipt.counts, given).toMatchObject({
        votes_changed_after_roll_call: already ? 0 : 1,
        votes_changed_already_in_source: already ? 1 : 0,
        votes_changed_not_found: CHANGED_VOTES.length - 1,
      });
      expect(await onFile(), given).toEqual(right);
    }
    for (const { given, source, problems } of bad) {
      const receipt = await ingestFixture(rt, 'voteview', await sourceWith(change, source));
      expect(receipt.status, given).toBe('failed');
      for (const problem of problems) expect(receipt.error, given).toContain(problem);
      expect(await onFile(), given).toEqual(right);
    }
  }, 120_000);

  it('is listed with the day and the first totals Voteview gives', () => {
    const line = SOURCE[change.bioguide]?.rollcall.split(',') ?? [];
    expect([line[3], line[5], line[7], line[8]]).toEqual(
      [votedOn, clerkNumber, first.yea, first.nay].map(String),
    );
  });

  it('is counted when the source does not have the roll call, or no longer has it', async () => {
    const rt = await people();
    const source = { date: votedOn, ...first, cast: CAST[change.from] };
    for (const [number, applied] of [
      [clerkNumber + 1, 0],
      [clerkNumber, 1],
      [clerkNumber + 2, 0],
    ] as const) {
      // Each is another roll call to Voteview too, so the one loaded before stays without votes.
      const dir = await sourceWith(change, { ...source, clerkNumber: number }, `90${number}`);
      const receipt = await ingestFixture(rt, 'voteview', dir);
      expect(receipt.status, receipt.error ?? '').toBe('succeeded');
      expect(receipt.counts).toMatchObject({
        votes_changed_after_roll_call: applied,
        votes_changed_not_found: CHANGED_VOTES.length - applied,
      });
    }
    expect(await onFile()).toBeUndefined();
  });
});
