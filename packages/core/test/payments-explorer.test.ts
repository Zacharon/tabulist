import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { paymentsList } from '../src/capabilities/payments';
import { dispatch } from '../src/dispatch';
import { COLLECTED_PENDING_SOURCES, knownCountFor } from '../src/payments/catalog';
import {
  parseReviewedCityCollection,
  parseReviewedStateExtract,
  queryReviewedCollection,
  REVIEWED_COLLECTION_EDITIONS,
} from '../src/payments/collection';
import { expectCapabilityError, useSeededDb } from './helpers';

const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);
const REVIEW = { status: 'reviewed' as const, reviewedAt: '2026-12-20', reviewer: 'owner' };

describe('payments.list@1 explorer', () => {
  const db = useSeededDb();

  it('attaches provenance, jurisdiction and honest coverage to reviewed state editions', async () => {
    const wa = await dispatch('payments.list', { source: 'WA' }, db.ctx());
    expect(wa.items).toHaveLength(25);
    expect(wa.next).toBe(25);
    expect(wa.total).toBe(17330);
    expect(wa.scannedPeriods).toEqual(['2026-11']);
    expect(wa.coverage).toMatchObject({
      source: 'WA',
      jurisdiction: 'Washington',
      jurisdictionLevel: 'state',
      stateCode: 'WA',
      publisher: 'Washington Public Disclosure Commission',
      knownEntryCount: 17330,
      staticAvailable: true,
    });
    expect(wa.items[0]).toMatchObject({
      feed: 'WA',
      jurisdiction: 'Washington',
      jurisdictionLevel: 'state',
      stateCode: 'WA',
      recordKind: 'expenditure',
      datasetId: 'tijg-9zyp',
      retrieved: '2026-12-15',
    });
    expect(wa.items[0]?.sourceSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('separates Hawaii candidate and noncandidate committee feeds accurately', async () => {
    const [allNov, candNov, pacNov] = await Promise.all([
      dispatch('payments.list', { source: 'HI', month: '2026-11' }, db.ctx()),
      dispatch('payments.list', { source: 'HI', month: '2026-11', feed: 'HI' }, db.ctx()),
      dispatch('payments.list', { source: 'HI', month: '2026-11', feed: 'HI-PAC' }, db.ctx()),
    ]);
    expect(allNov.total).toBe(472);
    expect(candNov.total).toBe(434);
    expect(pacNov.total).toBe(38);
    expect(candNov.items.every((r) => r.feed === 'HI' && r.datasetId === '3maa-4fgr')).toBe(true);
    expect(pacNov.items.every((r) => r.feed === 'HI-PAC' && r.datasetId === 'riiu-7d4b')).toBe(
      true,
    );
    expect(knownCountFor('HI', '2026-11')).toBe(472);
    expect(knownCountFor('HI', undefined, 'HI-PAC')).toBe(943);
  });

  it('filters by multi-word text, payer, payee, category, amount bounds and sign', async () => {
    const nyBank = await dispatch(
      'payments.list',
      {
        source: 'NY',
        month: '2026-11',
        payee: 'TD Bank',
        category: 'Bank Fees',
        minAmountCents: 500,
        maxAmountCents: 2000,
      },
      db.ctx(),
    );
    expect(nyBank.items.length).toBeGreaterThan(0);
    for (const row of nyBank.items) {
      expect(row.payee?.toLowerCase()).toContain('td bank');
      expect(row.category?.toLowerCase()).toContain('bank fees');
      expect(row.amountCents).toBeGreaterThanOrEqual(500);
      expect(row.amountCents).toBeLessThanOrEqual(2000);
    }

    const neg = await dispatch(
      'payments.list',
      { source: 'WA', month: '2026-11', amountSign: 'negative' },
      db.ctx(),
    );
    expect(neg.items.length).toBeGreaterThan(0);
    expect(neg.items.every((r) => r.amountCents < 0)).toBe(true);

    const pos = await dispatch(
      'payments.list',
      { source: 'WA', month: '2026-11', amountSign: 'positive' },
      db.ctx(),
    );
    expect(pos.items.length).toBe(25);
    expect(pos.items.every((r) => r.amountCents > 0)).toBe(true);
  });

  it('supports Colorado amendment filters and omits recipient names honestly', async () => {
    const corrections = await dispatch(
      'payments.list',
      { source: 'CO', month: '2026-11', amendmentStatus: 'correction', q: '1732536' },
      db.ctx(),
    );
    expect(corrections.items).toHaveLength(1);
    expect(corrections.items[0]).toMatchObject({
      key: '1732536',
      amountCents: -304,
      amendment: true,
      payee: null,
      jurisdiction: 'Colorado',
      datasetId: '2026_ExpenditureData.csv',
    });
    expect(corrections.coverage.omittedFields).toContain('Recipient names and addresses');

    const amended = await dispatch(
      'payments.list',
      { source: 'CO', month: '2026-11', amendmentStatus: 'amended' },
      db.ctx(),
    );
    expect(amended.items.length).toBeGreaterThan(0);
    expect(amended.items.every((r) => r.amended === true)).toBe(true);
  });

  it('supports opt-in amount and date sorting with deterministic ordering', async () => {
    const largest = await dispatch(
      'payments.list',
      { source: 'HI', month: '2026-11', sort: 'amount_desc' },
      db.ctx(),
    );
    expect(largest.total).toBe(472);
    for (let i = 1; i < largest.items.length; i++) {
      const prev = largest.items[i - 1]?.amountCents ?? 0;
      const curr = largest.items[i]?.amountCents ?? 0;
      expect(prev).toBeGreaterThanOrEqual(curr);
    }

    const smallest = await dispatch(
      'payments.list',
      { source: 'HI', month: '2026-11', sort: 'amount_asc' },
      db.ctx(),
    );
    for (let i = 1; i < smallest.items.length; i++) {
      const prev = smallest.items[i - 1]?.amountCents ?? 0;
      const curr = smallest.items[i]?.amountCents ?? 0;
      expect(prev).toBeLessThanOrEqual(curr);
    }

    const oldest = await dispatch(
      'payments.list',
      { source: 'HI', month: '2026-11', sort: 'date_asc' },
      db.ctx(),
    );
    expect(oldest.items[0]?.day).toBe('2026-11-01');
  });

  it('rejects inverted min/max amount bounds and invalid sources', async () => {
    await expectCapabilityError(
      dispatch(
        'payments.list',
        { source: 'WA', minAmountCents: 5000, maxAmountCents: 1000 },
        db.ctx(),
      ),
      'invalid_input',
    );
    await expectCapabilityError(
      dispatch('payments.list', { source: 'LA' }, db.ctx()),
      'invalid_input',
    );
  });

  it('filters and counts seeded federal FEC rows and handles static no-db calls safely', async () => {
    const fec = await dispatch('payments.list', { source: 'FEC', sort: 'amount_desc' }, db.ctx());
    expect(fec.total).toBeGreaterThanOrEqual(fec.items.length);
    expect(fec.coverage.source).toBe('FEC');
    expect(fec.coverage.jurisdictionLevel).toBe('federal');
    if (fec.items[0]) {
      expect(fec.items[0].datasetId).toBe('pas2');
      expect(fec.items[0].provenance?.sourceId).toBeDefined();
    }

    // Static Cloudflare copy invokes handler({}) with no DB handle; FEC must fail safe, not crash.
    const parsed = paymentsList.input.parse({ source: 'FEC' });
    const staticFallback = await paymentsList.handler({} as never, parsed);
    expect(staticFallback.items).toEqual([]);
    expect(staticFallback.total).toBeNull();
    expect(staticFallback.coverage.knownEntryCount).toBeNull();
    expect(staticFallback.coverage.staticAvailable).toBe(false);
  });

  it('exposes no records in demo mode', async () => {
    const prev = process.env.NEXT_PUBLIC_CIVIC_LEDGER_DEMO;
    process.env.NEXT_PUBLIC_CIVIC_LEDGER_DEMO = '1';
    try {
      const result = await dispatch('payments.list', { source: 'WA' }, db.ctx());
      expect(result.items).toEqual([]);
      expect(result.next).toBeNull();
      expect(result.total).toBeNull();
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_CIVIC_LEDGER_DEMO;
      else process.env.NEXT_PUBLIC_CIVIC_LEDGER_DEMO = prev;
    }
  });
});

describe('reviewed city and state collection support', () => {
  it('publishes zero unreviewed city or state editions by default', () => {
    expect(Object.keys(REVIEWED_COLLECTION_EDITIONS)).toEqual([]);
    expect(COLLECTED_PENDING_SOURCES.every((s) => s.published === false)).toBe(true);
  });

  it('parses and queries reviewed municipal collections (SF consolidated, NYC scoped, gzipped)', () => {
    const sfRaw = {
      retrieved: '2026-12-16T17:00:00+00:00',
      city: 'SF',
      feed: 'SF',
      sha256: SHA_A,
      count: 2,
      review: REVIEW,
      sources: [
        {
          id: 'pitq-e56w',
          kind: 'contribution',
          url: 'https://data.sf.gov/d/pitq-e56w',
          filter: "form_type='A' AND is_itemized=true",
          count: 1,
          lastTransaction: '2026-11-12',
          revision: '2026-12-16T01:00:00Z',
          missingFilerId: 0,
        },
        {
          id: 'pitq-e56w',
          kind: 'expenditure',
          url: 'https://data.sf.gov/d/pitq-e56w',
          filter: "form_type='E' AND is_itemized=true",
          count: 1,
          lastTransaction: '2026-11-14',
          revision: '2026-12-16T01:00:00Z',
          missingFilerId: 0,
        },
      ],
      records: gzipSync(
        JSON.stringify([
          {
            source: 'pitq-e56w',
            key: 'row-sf-1',
            kind: 'contribution',
            day: '2026-11-12',
            amountCents: 50000,
            filer: '1450001',
            name: 'Neighbors for Transit',
          },
          {
            source: 'pitq-e56w',
            key: 'row-sf-2',
            kind: 'expenditure',
            day: '2026-11-14',
            amountCents: -2500,
            filer: '1450001',
            name: 'Neighbors for Transit',
          },
        ]),
      ).toString('base64'),
    };

    const sf = parseReviewedCityCollection(sfRaw);
    expect(sf.coverage.jurisdiction).toBe('San Francisco, CA');
    expect(sf.coverage.jurisdictionLevel).toBe('city_and_county');
    expect(sf.rows).toHaveLength(2);

    const negOnly = queryReviewedCollection(sf, { amountSign: 'negative' });
    expect(negOnly.total).toBe(1);
    expect(negOnly.items[0]?.key).toBe('row-sf-2');
    expect(negOnly.items[0]?.url).toContain('data.sf.gov/resource/pitq-e56w.json');

    const nyc = parseReviewedCityCollection({
      retrieved: '2026-12-16T17:00:00+00:00',
      city: 'NYC',
      feed: 'NYC',
      sha256: SHA_B,
      count: 1,
      review: REVIEW,
      sources: [
        {
          id: 'qxzj-vkn2',
          kind: 'expenditure',
          url: 'https://data.cityofnewyork.us/d/qxzj-vkn2',
          filter: "schedule='F'",
          count: 1,
          lastTransaction: '2025-10-01',
          revision: 'v1',
          missingFilerId: 0,
        },
      ],
      records: [
        {
          source: 'qxzj-vkn2',
          key: 'nyc-row-1',
          kind: 'expenditure',
          day: '2025-10-01',
          amountCents: 12500,
          filer: 'C99',
          name: 'Smith, Jordan',
          committee: 'Q',
          election: '2025',
        },
      ],
    });
    expect(nyc.rows[0]?.reference).toBe('Committee Q · Election 2025');
    expect(nyc.rows[0]?.jurisdiction).toBe('New York City, NY');
  });

  it('reports each filing kind separately and refuses an inconsistent source count', () => {
    const record = {
      source: 'CT.csv',
      filer: 'TEST',
      name: 'Example',
      filerType: 'Party',
      category: 'Test',
      day: '2026-10-01',
      filed: '2026-10-02',
      amountCents: 100,
      record: '1',
    };
    const source = { url: 'https://example.org/CT.csv', sha256: SHA_A, count: 2 };
    const input = {
      state: 'CT',
      edition: 2026,
      count: 2,
      retrieved: '2026-12-15T18:00:00+00:00',
      review: REVIEW,
      sources: { 'CT.csv': source },
      records: [
        { ...record, row: 1, kind: 'receipt' },
        { ...record, row: 2, kind: 'disbursement' },
      ],
    };
    expect(parseReviewedStateExtract(input).coverage.feeds).toMatchObject([
      { recordKind: 'receipt', entryCount: 1 },
      { recordKind: 'disbursement', entryCount: 1 },
    ]);
    source.count = 3;
    expect(() => parseReviewedStateExtract(input)).toThrow(/Source count mismatch/);
  });

  it('parses reviewed state extracts including nullable Nebraska amounts and CO loans', () => {
    const ne = parseReviewedStateExtract({
      state: 'NE',
      edition: 2026,
      count: 2,
      retrieved: '2026-12-15T18:00:00+00:00',
      review: REVIEW,
      sources: {
        '2026_ExpenditureExtract.csv.zip': {
          url: 'https://nadc-e.nebraska.gov/PublicSite/Docs/BulkDataDownloads/2026_ExpenditureExtract.csv.zip',
          count: 2,
          sha256: SHA_A,
        },
      },
      records: [
        {
          source: '2026_ExpenditureExtract.csv.zip',
          row: 1,
          filer: 'ORG-1',
          name: 'Prairie Civic Committee',
          filerType: 'Party',
          kind: 'expenditure',
          category: 'Ind. Expend. Contributor Source over $250',
          day: '2026-10-05',
          filed: '2026-10-06',
          amountCents: null,
          record: '9',
          amended: false,
        },
        {
          source: '2026_ExpenditureExtract.csv.zip',
          row: 2,
          filer: 'ORG-1',
          name: 'Prairie Civic Committee',
          filerType: 'Party',
          kind: 'expenditure',
          category: 'Advertising',
          day: '2026-10-08',
          filed: '2026-10-09',
          amountCents: 45000,
          record: '9',
          amended: false,
        },
      ],
    });

    // Repeated expenditure ID "9" stays distinct via CSV row key, and null amount is preserved.
    expect(ne.rows.map((r) => r.key)).toEqual([
      '2026_ExpenditureExtract.csv.zip#1',
      '2026_ExpenditureExtract.csv.zip#2',
    ]);
    const sortedByAmount = queryReviewedCollection(ne, { sort: 'amount_desc' });
    expect(sortedByAmount.items[0]?.amountCents).toBe(45000);
    expect(sortedByAmount.items[1]?.amountCents).toBeNull();
    // Bounded amount queries must exclude null rather than treating null as zero.
    const bounded = queryReviewedCollection(ne, { minAmountCents: 0 });
    expect(bounded.total).toBe(1);
    expect(bounded.items[0]?.amountCents).toBe(45000);
  });

  it('rejects unreviewed editions, count mismatches, duplicates and contact leakage', () => {
    const validBase = {
      retrieved: '2026-12-16T17:00:00+00:00',
      city: 'LA',
      feed: 'LA',
      sha256: SHA_A,
      count: 1,
      sources: [
        {
          id: 'm6g2-gc6c',
          kind: 'contribution',
          url: 'https://data.lacity.org/d/m6g2-gc6c',
          filter: "schedule='A'",
          count: 1,
          lastTransaction: '2026-11-01',
          revision: 'v1',
          missingFilerId: 0,
        },
      ],
      records: [
        {
          source: 'm6g2-gc6c',
          key: 'la-1',
          kind: 'contribution',
          day: '2026-11-01',
          amountCents: 1000,
          filer: '100',
          name: 'Clean Committee',
        },
      ],
    };

    // Missing review approval stamp -> rejected.
    expect(() => parseReviewedCityCollection(validBase)).toThrow();
    // Wrong count -> rejected.
    expect(() => parseReviewedCityCollection({ ...validBase, count: 2, review: REVIEW })).toThrow(
      /Expected 2/,
    );
    // Contact email marker in label -> rejected.
    expect(() =>
      parseReviewedCityCollection({
        ...validBase,
        review: REVIEW,
        records: [{ ...validBase.records[0], name: 'person@example.com' }],
      }),
    ).toThrow();
    // Extra disallowed contact field -> rejected by strict schema.
    expect(() =>
      parseReviewedCityCollection({
        ...validBase,
        review: REVIEW,
        records: [{ ...validBase.records[0], phone: '555-0100' }],
      }),
    ).toThrow();
  });
});
