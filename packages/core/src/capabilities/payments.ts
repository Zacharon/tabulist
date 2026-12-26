import { gunzipSync } from 'node:zlib';
import {
  candidate,
  committee,
  type Db,
  person,
  committeeContribution as tx,
} from '@civic-ledger/db';
import { and, eq, gt, gte, ilike, lt, lte, or, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { defineCapability } from '../capability';
import {
  coverageFor,
  feedMetaFor,
  JurisdictionLevelSchema,
  knownCountFor,
  PaymentAmendmentStatusSchema,
  PaymentAmountSignSchema,
  PaymentCoverageSchema,
  PaymentRecordKindSchema,
  PaymentSortSchema,
  PUBLISHED_SOURCES,
  PublishedPaymentFeedSchema,
  PublishedPaymentSourceSchema,
  REVIEWED_PERIODS,
  type ReviewedPaymentPeriod,
  ReviewedPaymentPeriodSchema,
} from '../payments/catalog';
import {
  comparePayments,
  compilePaymentFilter,
  type FilterablePayment,
  hasActiveRowFilters,
  matchesCompiledFilter,
} from '../payments/query';
import { ProvenanceSchema } from '../schemas/common';
import { provenanceFields, withProvenance } from '../schemas/provenance';
import coloradoEdition from './colorado-payments.json';
import { containsPattern } from './person-card';

const PAGE_SIZE = 25;
const MAX_AMOUNT_CENTS = 100_000_000_000;

const rawStatePayment = z.object({
  feed: z.string(),
  key: z.string(),
  day: z.string().nullable(),
  payer: z.string(),
  payee: z.string().nullable(),
  amountCents: z.int(),
  category: z.string().nullable(),
  filer: z.string().nullable(),
  reference: z.string().nullable(),
});

const PaymentItemSchema = rawStatePayment.extend({
  amended: z.boolean().optional(),
  amendment: z.boolean().optional(),
  retrieved: z.string(),
  url: z.string(),
  provenance: ProvenanceSchema.optional(),
  memberSlug: z.string().nullish(),
  jurisdiction: z.string(),
  jurisdictionLevel: JurisdictionLevelSchema,
  stateCode: z.string().nullable(),
  recordKind: PaymentRecordKindSchema,
  publisher: z.string(),
  datasetId: z.string(),
  sourceSha256: z.string().nullable().optional(),
});
type PaymentItem = z.infer<typeof PaymentItemSchema>;

const PaymentsListInputSchema = z
  .strictObject({
    source: PublishedPaymentSourceSchema.default('FEC'),
    month: ReviewedPaymentPeriodSchema.optional(),
    q: z.string().trim().max(100).optional(),
    payer: z.string().trim().max(100).optional(),
    payee: z.string().trim().max(100).optional(),
    category: z.string().trim().max(120).optional(),
    feed: PublishedPaymentFeedSchema.optional(),
    amountSign: PaymentAmountSignSchema.optional(),
    amendmentStatus: PaymentAmendmentStatusSchema.optional(),
    minAmountCents: z.int().min(-MAX_AMOUNT_CENTS).max(MAX_AMOUNT_CENTS).optional(),
    maxAmountCents: z.int().min(-MAX_AMOUNT_CENTS).max(MAX_AMOUNT_CENTS).optional(),
    sort: PaymentSortSchema.default('date_desc'),
    offset: z.int().min(0).max(1_000_000).default(0),
  })
  .refine((v) => !v.amendmentStatus || v.amendmentStatus === 'all' || v.source === 'CO', {
    message: 'Amendment flags are available only for Colorado',
    path: ['amendmentStatus'],
  })
  .refine((v) => !v.feed || PUBLISHED_SOURCES[v.source].feeds.some((f) => f.feed === v.feed), {
    message: 'Select a feed belonging to the requested source',
    path: ['feed'],
  })
  .refine(
    (v) =>
      v.minAmountCents === undefined ||
      v.maxAmountCents === undefined ||
      v.minAmountCents <= v.maxAmountCents,
    {
      message: 'minAmountCents must be less than or equal to maxAmountCents',
      path: ['minAmountCents'],
    },
  );
type PaymentsListInput = z.output<typeof PaymentsListInputSchema>;

const PaymentsListOutputSchema = z.object({
  items: z.array(PaymentItemSchema),
  next: z.number().nullable(),
  total: z.int().min(0).nullable(),
  scannedPeriods: z.array(z.string()),
  coverage: PaymentCoverageSchema,
});

// Each month is megabytes, so it loads only when a search reaches it.
// The paths must be literal: bundlers cannot follow a computed one.
const editions = {
  '2026-11': () => import('../payments/2026-11.json'),
  '2026-10': () => import('../payments/2026-10.json'),
};

let coloradoCache: PaymentItem[] | undefined;
function loadColoradoPayments(): PaymentItem[] {
  if (coloradoCache) return coloradoCache;
  const meta = PUBLISHED_SOURCES.CO;
  const datasetId = meta.feeds[0]?.datasetId ?? '2026_ExpenditureData.csv';
  const { records, retrieved } = coloradoEdition;
  const raw: unknown[] = JSON.parse(gunzipSync(Buffer.from(records, 'base64')).toString());
  coloradoCache = raw.map((row) =>
    PaymentItemSchema.parse({
      ...(row as Record<string, unknown>),
      feed: 'CO',
      payee: null,
      retrieved,
      url: meta.publisherUrl,
      jurisdiction: meta.jurisdiction,
      jurisdictionLevel: meta.jurisdictionLevel,
      stateCode: meta.stateCode,
      recordKind: 'expenditure',
      publisher: meta.publisher,
      datasetId,
      sourceSha256: null,
    }),
  );
  return coloradoCache;
}

interface LoadedPeriod {
  retrieved: string;
  sources: Map<string, { url: string; sha256: string }>;
  rows: z.infer<typeof rawStatePayment>[];
}
const periodCache = new Map<ReviewedPaymentPeriod, LoadedPeriod>();

async function loadStatePeriod(period: ReviewedPaymentPeriod): Promise<LoadedPeriod> {
  const cached = periodCache.get(period);
  if (cached) return cached;
  const { default: edition } = await editions[period]();
  const rows = rawStatePayment
    .array()
    .parse(JSON.parse(gunzipSync(Buffer.from(edition.records, 'base64')).toString()));
  const sources = new Map(edition.sources.map((s) => [s.feed, { url: s.url, sha256: s.sha256 }]));
  const loaded: LoadedPeriod = { retrieved: edition.retrieved, sources, rows };
  periodCache.set(period, loaded);
  return loaded;
}

function hydrateStateRow(
  source: 'WA' | 'NY' | 'HI',
  row: z.infer<typeof rawStatePayment>,
  period: LoadedPeriod,
): PaymentItem {
  const feedInfo = period.sources.get(row.feed);
  if (!feedInfo) throw Error(`Missing source metadata for ${row.feed}`);
  const sourceMeta = PUBLISHED_SOURCES[source];
  const feedMeta = feedMetaFor(source, row.feed);
  const url = new URL(feedInfo.url);
  url.searchParams.set('$where', `:id='${row.key}'`);
  return {
    ...row,
    retrieved: period.retrieved,
    url: url.href,
    jurisdiction: sourceMeta.jurisdiction,
    jurisdictionLevel: sourceMeta.jurisdictionLevel,
    stateCode: sourceMeta.stateCode,
    recordKind: feedMeta?.recordKind ?? 'expenditure',
    publisher: sourceMeta.publisher,
    datasetId: feedMeta?.datasetId ?? row.feed,
    sourceSha256: feedInfo.sha256,
  };
}

function fecSearchCondition(q: string): SQL {
  if (/^C[0-9]{8}$/i.test(q)) return eq(committee.fecCommitteeId, q.toUpperCase());
  if (/^[HSP][0-9A-Z]{8}$/i.test(q) && /\d/.test(q)) {
    return eq(tx.recipientFecCandidateId, q.toUpperCase());
  }
  const words = q.trim().split(/\s+/).filter(Boolean);
  const clauses = words.map((word) => {
    const pattern = containsPattern(word);
    return or(
      ilike(committee.name, pattern),
      ilike(committee.fecCommitteeId, pattern),
      ilike(candidate.nameAsFiled, pattern),
      ilike(tx.recipientFecCandidateId, pattern),
      ilike(tx.fecSubId, pattern),
      ilike(tx.transactionType, pattern),
    );
  });
  return (clauses.length === 1 ? clauses[0] : and(...clauses)) as SQL;
}

function fecCategoryCondition(category: string): SQL {
  const lower = category.toLowerCase();
  if (lower === 'direct' || lower === 'direct contribution') return eq(tx.transactionType, '24K');
  if (lower === 'in-kind' || lower === 'in-kind contribution') return eq(tx.transactionType, '24Z');
  return ilike(tx.transactionType, containsPattern(category));
}

function buildFecWhere(input: PaymentsListInput): SQL | undefined {
  const conditions: (SQL | undefined)[] = [
    eq(tx.cycle, 2026),
    input.month ? sql`to_char(${tx.transactionDate},'YYYY-MM')=${input.month}` : undefined,
    input.q ? fecSearchCondition(input.q) : undefined,
    input.payer
      ? or(
          ilike(committee.name, containsPattern(input.payer)),
          ilike(committee.fecCommitteeId, containsPattern(input.payer)),
        )
      : undefined,
    input.payee
      ? or(
          ilike(candidate.nameAsFiled, containsPattern(input.payee)),
          ilike(tx.recipientFecCandidateId, containsPattern(input.payee)),
        )
      : undefined,
    input.category ? fecCategoryCondition(input.category) : undefined,
    input.amountSign === 'positive'
      ? gt(tx.amountCents, 0)
      : input.amountSign === 'negative'
        ? lt(tx.amountCents, 0)
        : undefined,
    input.minAmountCents !== undefined ? gte(tx.amountCents, input.minAmountCents) : undefined,
    input.maxAmountCents !== undefined ? lte(tx.amountCents, input.maxAmountCents) : undefined,
  ];
  return and(...conditions);
}

function fecOrderBy(sort: PaymentsListInput['sort']) {
  switch (sort) {
    case 'date_asc':
      return [sql`${tx.transactionDate} asc nulls last`, tx.fecSubId];
    case 'amount_desc':
      return [sql`${tx.amountCents} desc`, sql`${tx.transactionDate} desc nulls last`, tx.fecSubId];
    case 'amount_asc':
      return [sql`${tx.amountCents} asc`, sql`${tx.transactionDate} desc nulls last`, tx.fecSubId];
    default:
      return [sql`${tx.transactionDate} desc nulls last`, tx.fecSubId];
  }
}

async function queryFecPayments(db: Db | undefined, input: PaymentsListInput) {
  if (!db) {
    return {
      items: [],
      next: null,
      total: null,
      scannedPeriods: [],
      coverage: coverageFor('FEC', {
        month: input.month,
        knownEntryCountOverride: null,
        caveatOverride:
          'Federal committee contribution rows require the database and are unavailable in the static copy. Open a member page Money section or search FEC.gov directly.',
      }),
    };
  }
  const where = buildFecWhere(input);
  const [records, countRows] = await Promise.all([
    db
      .select({
        memberSlug: person.slug,
        key: tx.fecSubId,
        day: tx.transactionDate,
        payer: committee.name,
        filer: committee.fecCommitteeId,
        payee: candidate.nameAsFiled,
        candidateState: candidate.state,
        reference: tx.recipientFecCandidateId,
        amountCents: tx.amountCents,
        category: tx.transactionType,
        ...provenanceFields(tx),
      })
      .from(tx)
      .leftJoin(person, eq(tx.personId, person.id))
      .innerJoin(committee, eq(tx.committeeId, committee.id))
      .leftJoin(
        candidate,
        and(
          eq(candidate.fecCandidateId, tx.recipientFecCandidateId),
          eq(candidate.cycle, tx.cycle),
        ),
      )
      .where(where)
      .orderBy(...fecOrderBy(input.sort))
      .limit(PAGE_SIZE + 1)
      .offset(input.offset),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(tx)
      .innerJoin(committee, eq(tx.committeeId, committee.id))
      .leftJoin(
        candidate,
        and(
          eq(candidate.fecCandidateId, tx.recipientFecCandidateId),
          eq(candidate.cycle, tx.cycle),
        ),
      )
      .where(where),
  ]);

  const total = countRows[0]?.count ?? 0;
  const fecMeta = PUBLISHED_SOURCES.FEC;
  const items: PaymentItem[] = records.slice(0, PAGE_SIZE).map((r) => {
    const { candidateState, ...base } = r;
    return {
      ...withProvenance(base),
      feed: 'FEC',
      retrieved: r.retrievedAt.toISOString().slice(0, 10),
      url: `https://www.fec.gov/data/candidate/${encodeURIComponent(r.reference)}/?cycle=2026`,
      jurisdiction: candidateState
        ? `United States (Federal · ${candidateState})`
        : fecMeta.jurisdiction,
      jurisdictionLevel: 'federal',
      stateCode: candidateState ?? null,
      recordKind: 'contribution',
      publisher: fecMeta.publisher,
      datasetId: 'pas2',
      sourceSha256: null,
    };
  });
  const latestRetrieved = items[0]?.retrieved ?? null;
  return {
    items,
    next: records.length > PAGE_SIZE ? input.offset + PAGE_SIZE : null,
    total,
    scannedPeriods: [input.month ?? '2026'],
    coverage: coverageFor('FEC', { month: input.month, retrievedOverride: latestRetrieved }),
  };
}

function queryColoradoPayments(input: PaymentsListInput) {
  const all = loadColoradoPayments();
  const compiled = compilePaymentFilter(input);
  const rows = all.filter((row) => matchesCompiledFilter(row, compiled));
  if (input.sort !== 'date_desc') rows.sort(comparePayments(input.sort));
  const end = input.offset + PAGE_SIZE;
  const knownEntryCountOverride = input.month
    ? all.filter((row) => row.day?.startsWith(input.month as string)).length
    : all.length;
  return {
    items: rows.slice(input.offset, end),
    next: rows.length > end ? end : null,
    total: rows.length,
    scannedPeriods: input.month ? [input.month] : [...REVIEWED_PERIODS],
    coverage: coverageFor('CO', {
      month: input.month,
      feed: input.feed,
      knownEntryCountOverride,
    }),
  };
}

async function querySocrataSorted(
  source: 'WA' | 'NY' | 'HI',
  periods: readonly ReviewedPaymentPeriod[],
  input: PaymentsListInput,
) {
  const compiled = compilePaymentFilter(input);
  const matched: PaymentItem[] = [];
  for (const period of periods) {
    const loaded = await loadStatePeriod(period);
    for (const row of loaded.rows) {
      if (!row.feed.startsWith(source)) continue;
      const hydrated = hydrateStateRow(source, row, loaded);
      if (matchesCompiledFilter(hydrated, compiled)) matched.push(hydrated);
    }
  }
  matched.sort(comparePayments(input.sort));
  const end = input.offset + PAGE_SIZE;
  return {
    items: matched.slice(input.offset, end),
    next: matched.length > end ? end : null,
    total: matched.length,
    scannedPeriods: [...periods],
    coverage: coverageFor(source, { month: input.month, feed: input.feed }),
  };
}

function collectPeriodPage(
  source: 'WA' | 'NY' | 'HI',
  loaded: LoadedPeriod,
  compiled: ReturnType<typeof compilePaymentFilter>,
  offset: number,
  state: { items: PaymentItem[]; matchedCount: number },
): boolean {
  for (const row of loaded.rows) {
    if (!row.feed.startsWith(source)) continue;
    const hydrated = hydrateStateRow(source, row, loaded);
    if (!matchesCompiledFilter(hydrated, compiled)) continue;
    if (state.matchedCount >= offset + PAGE_SIZE) return true;
    if (state.matchedCount >= offset) state.items.push(hydrated);
    state.matchedCount++;
  }
  return false;
}

async function querySocrataDefaultOrder(
  source: 'WA' | 'NY' | 'HI',
  periods: readonly ReviewedPaymentPeriod[],
  input: PaymentsListInput,
) {
  const compiled = compilePaymentFilter(input);
  const unfiltered = !hasActiveRowFilters(input);
  const state = { items: [] as PaymentItem[], matchedCount: 0 };
  const scannedPeriods: string[] = [];

  for (const period of periods) {
    const loaded = await loadStatePeriod(period);
    scannedPeriods.push(period);
    // Stop early so older months (e.g. October) are never loaded when November fills the page.
    if (collectPeriodPage(source, loaded, compiled, input.offset, state)) {
      return {
        items: state.items,
        next: input.offset + PAGE_SIZE,
        total: unfiltered ? knownCountFor(source, input.month, input.feed) : null,
        scannedPeriods,
        coverage: coverageFor(source, { month: input.month, feed: input.feed }),
      };
    }
  }
  return {
    items: state.items,
    next: null,
    total: state.matchedCount,
    scannedPeriods,
    coverage: coverageFor(source, { month: input.month, feed: input.feed }),
  };
}

export const paymentsList = defineCapability({
  name: 'payments.list',
  version: 1,
  kind: 'read',
  audience: 'public',
  summary:
    'Reported federal committee contributions to candidates in the 2026 cycle, or reviewed state campaign expenditures in WA, CO (filer and category), NY (named entities) and HI (candidates and noncandidate committees) in October and November 2026. Supports text, payer, payee, category, feed, amount range, adjustment and amendment filters, plus opt-in sorting. Amounts are signed cents.',
  input: PaymentsListInputSchema,
  output: PaymentsListOutputSchema,
  async handler({ db }, input) {
    if (process.env.NEXT_PUBLIC_CIVIC_LEDGER_DEMO === '1') {
      return {
        items: [],
        next: null,
        total: null,
        scannedPeriods: [],
        coverage: coverageFor(input.source, {
          month: input.month,
          feed: input.feed,
          knownEntryCountOverride: null,
          caveatOverride: 'Campaign payments are unavailable in the demonstration.',
        }),
      };
    }
    if (input.source === 'FEC') return queryFecPayments(db, input);
    if (input.source === 'CO') return queryColoradoPayments(input);
    const periods: readonly ReviewedPaymentPeriod[] = input.month
      ? [input.month]
      : REVIEWED_PERIODS;
    if (input.sort === 'date_desc') return querySocrataDefaultOrder(input.source, periods, input);
    return querySocrataSorted(input.source, periods, input);
  },
});

export type PaymentListItem = FilterablePayment & {
  provenance?: z.infer<typeof ProvenanceSchema>;
  memberSlug?: string | null;
};
