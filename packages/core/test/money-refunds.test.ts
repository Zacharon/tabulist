import { refreshPersonCard } from '@civic-ledger/db';
import { sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { industryBreakdown, shareOf } from '../src/capabilities/money';
import { dispatch } from '../src/dispatch';
import { useSeededDb } from './helpers';

// Regression for real 2026 data (DECISIONS A29): refunds (negative pas2 rows) made the
// uncoded group net-negative, so a net-based coverage reached 2.0 and -0.39.
const db = useSeededDb();
const REFUNDED = 'avery-ashvale';
const ONLY_REFUNDS = 'blair-brindlemoor';
const TIED = 'dana-dunmere';

let tiedIndustry: { id: string; name: string; sector: string };

const exec = (query: ReturnType<typeof sql>) => db.handle().db.execute(query);

async function addContribution(slug: string, committeeFecId: string, cents: number, key: string) {
  await exec(sql`
    insert into committee_contribution
      (fec_sub_id, committee_id, recipient_fec_candidate_id, person_id, cycle, amount_cents,
       transaction_date, transaction_type, source_id, source_key, ingest_run_id, retrieved_at)
    select ${key}, c.id, t.fec_candidate_id, p.id, t.cycle, ${cents}, '2024-11-01', '24K',
       'dev-seed', ${`test:${key}`}, 1, now()
    from person p
    join candidate_cycle_totals t on t.person_id = p.id
    join committee c on c.fec_committee_id = ${committeeFecId}
    where p.slug = ${slug}`);
}

async function addCommittee(fecId: string, name: string, industryId?: string) {
  await exec(sql`
    insert into committee (fec_committee_id, name, source_id, source_key, ingest_run_id, retrieved_at)
    values (${fecId}, ${name}, 'dev-seed', ${`test:${fecId}`}, 1, now())`);
  if (!industryId) return;
  await exec(sql`
    insert into committee_industry
      (committee_id, industry_id, method, confidence, source_id, source_key, ingest_run_id, retrieved_at)
    select id, ${industryId}, 'curated', 1, 'dev-seed', ${`test:${fecId}`}, 1, now()
    from committee where fec_committee_id = ${fecId}`);
}

async function codedCommitteeOf(slug: string): Promise<{ fecId: string; cents: number }> {
  const result = await exec(sql`
    select c.fec_committee_id as fec_id, sum(cc.amount_cents)::bigint as cents
    from committee_contribution cc
    join person p on p.id = cc.person_id
    join committee c on c.id = cc.committee_id
    join committee_industry ci on ci.committee_id = c.id
    where p.slug = ${slug}
    group by 1 order by 2 desc, 1 limit 1`);
  const row = result.rows[0] as { fec_id: string; cents: string } | undefined;
  if (!row) throw new Error('seed person has no coded PAC money');
  return { fecId: row.fec_id, cents: Number(row.cents) };
}

beforeAll(async () => {
  // A large refund from an uncoded committee (the member's own principal committee in the
  // seed) and a refund that takes one coded industry below zero.
  const uncoded = await exec(sql`
    select c.fec_committee_id as fec_id from committee c
    left join committee_industry ci on ci.committee_id = c.id
    where ci.id is null and c.designation = 'P' order by 1 limit 1`);
  const uncodedId = (uncoded.rows[0] as { fec_id: string }).fec_id;
  await addContribution(REFUNDED, uncodedId, 1_000_000, 'test-uncoded-gift');
  await addContribution(REFUNDED, uncodedId, -6_000_000, 'test-uncoded-refund');
  const coded = await codedCommitteeOf(REFUNDED);
  await addContribution(REFUNDED, coded.fecId, -(coded.cents + 250_000), 'test-coded-refund');

  // A member whose only PAC entries are refunds: no positive base at all.
  await exec(
    sql`delete from committee_contribution where person_id = (select id from person where slug = ${ONLY_REFUNDS})`,
  );
  await addContribution(ONLY_REFUNDS, uncodedId, -500_000, 'test-only-refund');

  // Equal nets, one name on two committees, and a committee that got back more than it gave.
  // Added in an order that is neither the amount order nor the id order.
  await exec(
    sql`delete from committee_contribution where person_id = (select id from person where slug = ${TIED})`,
  );
  const industries = await exec(sql`select id, name, sector from industry order by id limit 1`);
  tiedIndustry = industries.rows[0] as typeof tiedIndustry;
  await addCommittee('C99TIE03', 'Same Name PAC (fictional)');
  await addCommittee('C99TIE01', 'Same Name PAC (fictional)', tiedIndustry.id);
  await addCommittee('C99TIE02', 'Other PAC (fictional)', tiedIndustry.id);
  await addCommittee('C99TIE04', 'Refunded PAC (fictional)', tiedIndustry.id);
  await addContribution(TIED, 'C99TIE03', 300_000, 'test-tie-3');
  await addContribution(TIED, 'C99TIE02', 500_000, 'test-tie-2');
  await addContribution(TIED, 'C99TIE01', 200_000, 'test-tie-1a');
  await addContribution(TIED, 'C99TIE01', 100_000, 'test-tie-1b');
  await addContribution(TIED, 'C99TIE04', 400_000, 'test-tie-4-gift');
  await addContribution(TIED, 'C99TIE04', -900_000, 'test-tie-4-refund');

  // Negative receipts and a negative unitemized amount (both seen in 2026 FEC files).
  await exec(sql`
    update candidate_cycle_totals set total_receipts_cents = -8829298
    where person_id = (select id from person where slug = ${ONLY_REFUNDS})`);
  await exec(sql`
    update candidate_cycle_summary set unitemized_individual_cents = -730983
    where person_id = (select id from person where slug = ${ONLY_REFUNDS})`);
  // 60 small expenditures from one spender: more than the itemized cap.
  await exec(sql`
    insert into independent_expenditure
      (spender_fec_committee_id, fec_transaction_id, spender_name, candidate_fec_id, person_id,
       support_oppose, cycle, amount_cents, expenditure_date, source_id, source_key,
       ingest_run_id, retrieved_at)
    select 'C99TEST01', 'TEST-' || g, 'Test Spender (fictional)', t.fec_candidate_id, p.id,
      'oppose', t.cycle, 10000 + g, date '2024-10-01' + g, 'dev-seed', 'test-ie:' || g, 1, now()
    from generate_series(1, 60) g
    join person p on p.slug = ${REFUNDED}
    join candidate_cycle_totals t on t.person_id = p.id`);
  await refreshPersonCard(db.handle().db);
});

describe('outside spending', () => {
  it('sums every expenditure per spender and lists only the largest items', async () => {
    const { outsideSpending: o } = await dispatch('money.summary', { slug: REFUNDED }, db.ctx());
    expect(o.items).toHaveLength(50);
    expect(o.itemCount).toBeGreaterThanOrEqual(60);
    const bySide = (side: 'support' | 'oppose') =>
      o.spenders.filter((s) => s.supportOppose === side).reduce((n, s) => n + s.amountCents, 0);
    expect(bySide('support')).toBe(o.supportCents);
    expect(bySide('oppose')).toBe(o.opposeCents);
    const test = o.spenders.find((s) => s.spenderFecCommitteeId === 'C99TEST01');
    expect(test).toMatchObject({ expenditures: 60, amountCents: 60 * 10000 + 1830 });
    expect(test?.latestDate).toBe('2024-11-30');
    const amounts = o.items.map((i) => i.amountCents);
    expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
  });
});

describe('share math with refunds', () => {
  it('money.summary keeps coverage and shares in [0, 1] and states refunds', async () => {
    const result = await dispatch('money.summary', { slug: REFUNDED }, db.ctx());
    const c = result.industryCoding;
    expect(c.uncodedCents).toBeLessThan(0);
    expect(c.refundsCents).toBeLessThan(0);
    expect(c.totalCents).toBe(c.grossCents + c.refundsCents);
    expect(c.codedGrossCents + c.uncodedGrossCents).toBe(c.grossCents);
    expect(c.coverage).toBe(c.codedGrossCents / c.grossCents);
    expect(c.coverage).toBeGreaterThanOrEqual(0);
    expect(c.coverage).toBeLessThanOrEqual(1);

    const shares = result.industries.reduce((n, i) => n + i.share, 0);
    expect(shares + c.uncodedGrossCents / c.grossCents).toBeCloseTo(1, 10);
    expect(result.industries.some((i) => i.amountCents < 0)).toBe(true);
    for (const i of result.industries) expect(i.amountCents).toBe(i.grossCents + i.refundsCents);
    expect(result.topCommittees.every((t) => t.amountCents > 0)).toBe(true);
  });

  it('person_card uses the same coverage and lists only net-positive industries', async () => {
    const [money, profile] = await Promise.all([
      dispatch('money.summary', { slug: REFUNDED }, db.ctx()),
      dispatch('people.get', { slug: REFUNDED }, db.ctx()),
    ]);
    expect(profile.card.industryCodingCoverage).toBeCloseTo(
      money.industryCoding.coverage ?? -1,
      12,
    );
    expect(profile.card.topIndustries.length).toBeGreaterThan(0);
    expect(profile.card.topIndustries.every((i) => i.amountCents > 0)).toBe(true);
    const negative = money.industries.filter((i) => i.amountCents <= 0).map((i) => i.industry.id);
    expect(profile.card.topIndustries.some((i) => negative.includes(i.id))).toBe(false);
  });

  it('a member with only refunds and negative receipts gets null shares, not nonsense', async () => {
    const [money, profile, table] = await Promise.all([
      dispatch('money.summary', { slug: ONLY_REFUNDS }, db.ctx()),
      dispatch('people.get', { slug: ONLY_REFUNDS }, db.ctx()),
      dispatch('explore.table', { filters: { q: 'Brindlemoor' } }, db.ctx()),
    ]);
    expect(money.industryCoding).toMatchObject({ grossCents: 0, coverage: null });
    expect(money.industries).toEqual([]);
    expect(money.topCommittees).toEqual([]);
    expect(money.totals?.pacShare).toBeNull();
    expect(money.smallDollar?.share).toBeNull();
    expect(profile.card).toMatchObject({
      industryCodingCoverage: null,
      pacShare: null,
      smallDollarShare: null,
      topIndustries: [],
    });
    expect(table.rows[0]?.industryCodingCoverage).toBeNull();
  });
});

describe('one read of the contributions for industries and top committees', () => {
  it('orders equal nets by FEC id and keeps committees that share a name apart', async () => {
    const { topCommittees } = await dispatch('money.summary', { slug: TIED }, db.ctx());
    const same = { name: 'Same Name PAC (fictional)', amountCents: 300_000 };
    expect(topCommittees).toEqual([
      {
        fecCommitteeId: 'C99TIE02',
        name: 'Other PAC (fictional)',
        amountCents: 500_000,
        industry: tiedIndustry,
      },
      { fecCommitteeId: 'C99TIE01', ...same, industry: tiedIndustry },
      { fecCommitteeId: 'C99TIE03', ...same, industry: null },
    ]);
  });

  it('leaves a refund-heavy committee off the list but counts it in its industry', async () => {
    const result = await dispatch('money.summary', { slug: TIED }, db.ctx());
    expect(result.topCommittees.map((c) => c.fecCommitteeId)).not.toContain('C99TIE04');
    expect(result.industries).toEqual([
      {
        industry: tiedIndustry,
        amountCents: 300_000,
        grossCents: 1_200_000,
        refundsCents: -900_000,
        share: 0.8,
      },
    ]);
    expect(result.industryCoding).toMatchObject({ totalCents: 600_000, uncodedCents: 300_000 });
  });

  it('queries the contributions exactly once', async () => {
    const handle = db.handle();
    if (handle.kind !== 'pglite') throw new Error('The default suite runs on PGlite');
    const query = vi.spyOn(handle.client, 'query');
    try {
      const result = await dispatch('money.summary', { slug: TIED }, db.ctx());
      expect(result.industries).toHaveLength(1);
      expect(result.topCommittees).toHaveLength(3);
      const reads = query.mock.calls.filter(([text]) => text.includes('"committee_contribution"'));
      expect(reads).toHaveLength(1);
    } finally {
      query.mockRestore();
    }
  });
});

describe('industryBreakdown / shareOf (pure)', () => {
  it('returns null coverage for zero and refund-only totals', () => {
    expect(industryBreakdown([]).industryCoding.coverage).toBeNull();
    const refundOnly = industryBreakdown([
      { id: null, name: null, sector: null, netCents: -500, grossCents: 0 },
    ]);
    expect(refundOnly.industryCoding).toMatchObject({ coverage: null, refundsCents: -500 });
    expect(refundOnly.industries).toEqual([]);
  });

  it('never exceeds 1 when the uncoded group nets negative', () => {
    const result = industryBreakdown([
      { id: 'a', name: 'A', sector: 'S', netCents: 3_000, grossCents: 3_000 },
      { id: null, name: null, sector: null, netCents: -1_500, grossCents: 1_000 },
    ]);
    expect(result.industryCoding.coverage).toBe(0.75);
    expect(result.industries[0]?.share).toBe(0.75);
  });

  it('shareOf guards non-positive bases and out-of-range parts', () => {
    expect(shareOf(5, 10)).toBe(0.5);
    expect(shareOf(0, 10)).toBe(0);
    expect(shareOf(5, 0)).toBeNull();
    expect(shareOf(5, -10)).toBeNull();
    expect(shareOf(-1, 10)).toBeNull();
    expect(shareOf(11, 10)).toBeNull();
    expect(shareOf(null, 10)).toBeNull();
  });
});
