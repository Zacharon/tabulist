import { gunzipSync } from 'node:zlib';
import { z } from 'zod';
import { IsoDateSchema } from '../schemas/common';
import type { JurisdictionLevel, PaymentCoverage, PaymentRecordKind, PaymentSort } from './catalog';
import {
  comparePayments,
  compilePaymentFilter,
  type FilterablePayment,
  matchesCompiledFilter,
  type PaymentFilterCriteria,
} from './query';

/**
 * Mandatory human review stamp required before any collected city or state archive can be loaded
 * into the public explorer. Unreviewed or draft collector output is always rejected.
 */
export const ReviewApprovalSchema = z.strictObject({
  status: z.literal('reviewed'),
  reviewedAt: IsoDateSchema,
  reviewer: z.string().trim().min(1).max(80),
});
export type ReviewApproval = z.infer<typeof ReviewApprovalSchema>;

const SafeLabelSchema = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine((v) => !v.includes('@'), 'Contact email markers are not permitted in public editions');

const CityFeedCodeSchema = z.enum(['LA', 'OAK', 'SF', 'NYC', 'WA', 'HI', 'HI-PAC']);
export type CityFeedCode = z.infer<typeof CityFeedCodeSchema>;

const CitySourceMetaSchema = z.strictObject({
  id: z.string().min(1),
  kind: z.enum(['contribution', 'expenditure']),
  url: z.url({ protocol: /^https$/ }),
  filter: z.string().min(1),
  count: z.int().min(1),
  lastTransaction: IsoDateSchema,
  revision: z.string().min(1),
  missingFilerId: z.int().min(0),
});

const CityRawRowSchema = z.strictObject({
  source: z.string().min(1),
  key: z.string().trim().min(1),
  kind: z.enum(['contribution', 'expenditure']),
  day: IsoDateSchema,
  amountCents: z.int(),
  filer: z.string().trim().min(1).nullable(),
  name: SafeLabelSchema,
  office: z.string().nullish(),
  jurisdiction: z.string().nullish(),
  jurisdiction_type: z.string().nullish(),
  jurisdiction_county: z.string().nullish(),
  cash_or_in_kind: z.string().nullish(),
  report_number: z.string().nullish(),
  election_year: z.string().nullish(),
  election_period: z.string().nullish(),
  non_monetary_yes_or_no: z.string().nullish(),
  committee: z.string().nullish(),
  election: z.string().nullish(),
});

export const ReviewedCityCollectionEditionSchema = z.strictObject({
  retrieved: z.string().min(10),
  feed: CityFeedCodeSchema,
  city: z.enum(['LA', 'OAK', 'SF', 'NYC']).optional(),
  state: z.enum(['WA', 'HI']).optional(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  count: z.int().min(1),
  sources: z.array(CitySourceMetaSchema).min(1),
  records: z.union([z.array(CityRawRowSchema).min(1), z.string().min(1)]),
  review: ReviewApprovalSchema,
});
export type ReviewedCityCollectionEdition = z.infer<typeof ReviewedCityCollectionEditionSchema>;

const StateExtractCodeSchema = z.enum(['CT', 'NE', 'CO']);
export type StateExtractCode = z.infer<typeof StateExtractCodeSchema>;

const StateExtractSourceMetaSchema = z.strictObject({
  url: z.url({ protocol: /^https$/ }),
  count: z.int().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

const StateExtractRawRowSchema = z.strictObject({
  source: z.string().min(1),
  row: z.int().min(1),
  filer: z.string().trim().min(1),
  name: SafeLabelSchema,
  filerType: z.string().trim().min(1),
  kind: z.enum(['receipt', 'disbursement', 'expenditure', 'loan', 'payment']),
  category: z.string().trim().min(1),
  day: IsoDateSchema,
  filed: IsoDateSchema,
  amountCents: z.int().nullable(),
  report: z.string().nullish(),
  record: z.string().nullish(),
  status: z.string().nullish(),
  amended: z.boolean().optional(),
  amendment: z.boolean().optional(),
  amendedRecord: z.string().nullish(),
});

export const ReviewedStateExtractEditionSchema = z.strictObject({
  state: StateExtractCodeSchema,
  edition: z.int().min(2020).max(2100),
  count: z.int().min(1),
  retrieved: z.string().min(10),
  sources: z.record(z.string().min(1), StateExtractSourceMetaSchema),
  records: z.union([z.array(StateExtractRawRowSchema).min(1), z.string().min(1)]),
  review: ReviewApprovalSchema,
});
export type ReviewedStateExtractEdition = z.infer<typeof ReviewedStateExtractEditionSchema>;

interface CollectionJurisdictionInfo {
  label: string;
  jurisdiction: string;
  jurisdictionLevel: JurisdictionLevel;
  stateCode: string;
  publisher: string;
  caveat: string;
  omittedFields: readonly string[];
}

const CITY_JURISDICTION: Record<CityFeedCode, CollectionJurisdictionInfo> = {
  LA: {
    label: 'Los Angeles',
    jurisdiction: 'Los Angeles, CA',
    jurisdictionLevel: 'city',
    stateCode: 'CA',
    publisher: 'Los Angeles City Ethics Commission',
    caveat:
      'City candidate and officeholder CA460 Schedule A and expenditure filings. Excludes miscellaneous cash increases, undated rows and donor/vendor identities.',
    omittedFields: ['Donor and vendor names', 'Addresses and contact details', 'Free-text memos'],
  },
  OAK: {
    label: 'Oakland',
    jurisdiction: 'Oakland, CA',
    jurisdictionLevel: 'city',
    stateCode: 'CA',
    publisher: 'City of Oakland Public Ethics Commission',
    caveat:
      'E-filed Form 460 itemized entries ($100+). Excludes donor/vendor identities and unitemized transactions; do not sum entries as net totals.',
    omittedFields: ['Donor and vendor names', 'Addresses and contact details'],
  },
  SF: {
    label: 'San Francisco',
    jurisdiction: 'San Francisco, CA',
    jurisdictionLevel: 'city_and_county',
    stateCode: 'CA',
    publisher: 'San Francisco Ethics Commission (DataSF)',
    caveat:
      'Consolidated City and County of San Francisco itemized Schedule A and E entries (most recent filing versions). Counted once as a consolidated jurisdiction.',
    omittedFields: ['Donor and vendor names', 'Addresses and contact details'],
  },
  NYC: {
    label: 'New York City',
    jurisdiction: 'New York City, NY',
    jurisdictionLevel: 'city',
    stateCode: 'NY',
    publisher: 'New York City Campaign Finance Board',
    caveat:
      'Regular campaign Schedule ABC contributions and Schedule F expenditures; candidate IDs are scoped by committee and election. Excludes special-election datasets.',
    omittedFields: ['Donor and vendor names', 'Addresses and contact details'],
  },
  WA: {
    label: 'Washington (full window)',
    jurisdiction: 'Washington',
    jurisdictionLevel: 'state',
    stateCode: 'WA',
    publisher: 'Washington Public Disclosure Commission',
    caveat:
      'Contributions retain reported campaign jurisdiction where provided; expenditures carry report numbers only. Do not sum with two-month editions.',
    omittedFields: ['Donor and vendor names', 'Addresses and contact details'],
  },
  HI: {
    label: 'Hawaii candidates (full window)',
    jurisdiction: 'Hawaii',
    jurisdictionLevel: 'state',
    stateCode: 'HI',
    publisher: 'Hawaii Campaign Spending Commission',
    caveat:
      'Candidate contributions and expenditures across state and county offices. Do not sum with two-month editions.',
    omittedFields: ['Donor and vendor names', 'Addresses and contact details'],
  },
  'HI-PAC': {
    label: 'Hawaii noncandidate committees (full window)',
    jurisdiction: 'Hawaii',
    jurisdictionLevel: 'state',
    stateCode: 'HI',
    publisher: 'Hawaii Campaign Spending Commission',
    caveat:
      'Noncandidate committee contributions and expenditures. Do not sum with two-month editions.',
    omittedFields: ['Donor and vendor names', 'Addresses and contact details'],
  },
};

const STATE_EXTRACT_JURISDICTION: Record<StateExtractCode, CollectionJurisdictionInfo> = {
  CT: {
    label: 'Connecticut',
    jurisdiction: 'Connecticut',
    jurisdictionLevel: 'state',
    stateCode: 'CT',
    publisher: 'Connecticut State Elections Enforcement Commission (eCRIS)',
    caveat:
      'Reporting-year party, PAC, candidate and exploratory committee receipts and disbursements. Receipt rows carry no amendment status flag; do not sum as net spending.',
    omittedFields: ['Donor and payee names', 'Addresses and contact details', 'Free-text notes'],
  },
  NE: {
    label: 'Nebraska',
    jurisdiction: 'Nebraska',
    jurisdictionLevel: 'state',
    stateCode: 'NE',
    publisher: 'Nebraska Accountability and Disclosure Commission',
    caveat:
      'Reporting-year contribution, loan and expenditure extracts. Some contributor-source disclosures have no reported amount (kept null, never zero); expenditure IDs can repeat.',
    omittedFields: ['Donor and payee names', 'Addresses and contact details'],
  },
  CO: {
    label: 'Colorado loans',
    jurisdiction: 'Colorado',
    jurisdictionLevel: 'state',
    stateCode: 'CO',
    publisher: 'Colorado Secretary of State (TRACER)',
    caveat:
      'Loan records and loan payments from the TRACER loan archive. Separate from expenditure records; amended rows remain visible alongside corrections.',
    omittedFields: ['Lender and contact details'],
  },
};

export interface ParsedReviewedCollection {
  code: string;
  review: ReviewApproval;
  coverage: PaymentCoverage;
  rows: readonly FilterablePayment[];
}

function decodeRows<T>(raw: T[] | string, schema: z.ZodType<T>): T[] {
  if (Array.isArray(raw)) return z.array(schema).parse(raw);
  const inflated = gunzipSync(Buffer.from(raw, 'base64')).toString();
  return z.array(schema).parse(JSON.parse(inflated));
}

function inferWaJurisdictionLevel(type?: string | null): JurisdictionLevel {
  const normalized = (type ?? '').trim().toLowerCase();
  if (!normalized) return 'state';
  if (normalized.includes('statewide') || normalized.includes('legislative')) return 'state';
  if (normalized.includes('county')) return 'county';
  if (normalized.includes('city') || normalized.includes('town')) return 'city';
  return 'other';
}

function cityCategoryOf(row: z.infer<typeof CityRawRowSchema>): string | null {
  const parts = [
    row.kind === 'contribution' ? 'Contribution' : 'Expenditure',
    row.cash_or_in_kind,
    row.non_monetary_yes_or_no === 'Y' ? 'Non-monetary' : null,
    row.office,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

function cityReferenceOf(row: z.infer<typeof CityRawRowSchema>): string | null {
  const parts = [
    row.report_number,
    row.committee ? `Committee ${row.committee}` : null,
    row.election ? `Election ${row.election}` : null,
    row.election_year ? `Cycle ${row.election_year}` : null,
    row.election_period,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

function socrataRowUrl(portalUrl: string, datasetId: string, key: string): string {
  const parsed = new URL(portalUrl);
  const resource = new URL(`https://${parsed.host}/resource/${encodeURIComponent(datasetId)}.json`);
  resource.searchParams.set('$where', `:id='${key}'`);
  return resource.href;
}

/**
 * Validates and normalizes a reviewed city/state collection file produced by
 * `scripts/finance/cities.py` with an explicit `review` approval stamp.
 */
export function parseReviewedCityCollection(input: unknown): ParsedReviewedCollection {
  const edition = ReviewedCityCollectionEditionSchema.parse(input);
  const rows = decodeRows(edition.records, CityRawRowSchema);
  if (rows.length !== edition.count) {
    throw new Error(`Expected ${edition.count} records for ${edition.feed}, found ${rows.length}`);
  }
  const sourceById = new Map(edition.sources.map((s) => [s.id, s]));
  const meta = CITY_JURISDICTION[edition.feed];
  const retrievedDay = edition.retrieved.slice(0, 10);
  const seen = new Set<string>();
  const periods = new Set<string>();
  const normalized: FilterablePayment[] = [];

  for (const row of rows) {
    const source = sourceById.get(row.source);
    if (!source) throw new Error(`Unknown source dataset ${row.source} in ${edition.feed}`);
    const uniqueKey = `${row.source}:${row.key}`;
    if (seen.has(uniqueKey)) throw new Error(`Duplicate record key ${uniqueKey}`);
    seen.add(uniqueKey);
    periods.add(row.day.slice(0, 7));

    const jurisdiction =
      edition.feed === 'WA' && row.jurisdiction?.trim()
        ? `${row.jurisdiction.trim()}, WA`
        : meta.jurisdiction;
    const jurisdictionLevel =
      edition.feed === 'WA' && row.jurisdiction?.trim()
        ? inferWaJurisdictionLevel(row.jurisdiction_type)
        : meta.jurisdictionLevel;

    normalized.push({
      feed: edition.feed,
      key: row.key,
      day: row.day,
      payer: row.name,
      payee: null,
      amountCents: row.amountCents,
      category: cityCategoryOf(row),
      filer: row.filer,
      reference: cityReferenceOf(row),
      jurisdiction,
      jurisdictionLevel,
      stateCode: meta.stateCode,
      recordKind: row.kind,
      publisher: meta.publisher,
      datasetId: row.source,
      retrieved: retrievedDay,
      url: socrataRowUrl(source.url, row.source, row.key),
      sourceSha256: edition.sha256,
    });
  }

  const sortedPeriods = [...periods].sort((a, b) => b.localeCompare(a));
  return {
    code: edition.feed,
    review: edition.review,
    rows: normalized,
    coverage: {
      source: edition.feed,
      label: meta.label,
      jurisdiction: meta.jurisdiction,
      jurisdictionLevel: meta.jurisdictionLevel,
      stateCode: meta.stateCode,
      publisher: meta.publisher,
      publisherUrl: edition.sources[0]?.url ?? '',
      periodCoverage:
        sortedPeriods.length > 0
          ? `${sortedPeriods.at(-1)} through ${sortedPeriods[0]}`
          : 'Reviewed collection',
      retrieved: retrievedDay,
      availablePeriods: sortedPeriods,
      knownEntryCount: normalized.length,
      feeds: edition.sources.map((s) => ({
        feed: `${edition.feed}:${s.kind}`,
        label: `${meta.label} ${s.kind}s`,
        recordKind: s.kind,
        datasetId: s.id,
        entryCount: s.count,
      })),
      omittedFields: [...meta.omittedFields],
      caveat: meta.caveat,
      staticAvailable: true,
    },
  };
}

function mapExtractKind(kind: z.infer<typeof StateExtractRawRowSchema>['kind']): PaymentRecordKind {
  return kind === 'payment' ? 'loan_payment' : kind;
}

function extractFeeds(code: string, name: string, expected: number, rows: FilterablePayment[]) {
  const records = rows.filter((row) => row.datasetId === name);
  if (records.length !== expected)
    throw new Error(
      `Source count mismatch for ${name}: expected ${expected}, found ${records.length}`,
    );
  const counts = new Map<PaymentRecordKind, number>();
  for (const row of records) counts.set(row.recordKind, (counts.get(row.recordKind) ?? 0) + 1);
  return [...counts].map(([recordKind, entryCount]) => ({
    feed: code,
    label: name,
    recordKind,
    datasetId: name,
    entryCount,
  }));
}

function extractReferenceOf(row: z.infer<typeof StateExtractRawRowSchema>): string | null {
  const amendedRef =
    row.amendedRecord && row.amendedRecord !== '0' ? `Amends ${row.amendedRecord}` : null;
  return [row.record, row.report, amendedRef].filter(Boolean).join(' · ') || null;
}

function normalizeExtractRow(
  row: z.infer<typeof StateExtractRawRowSchema>,
  source: z.infer<typeof StateExtractSourceMetaSchema>,
  meta: CollectionJurisdictionInfo,
  code: string,
  retrievedDay: string,
): FilterablePayment {
  return {
    feed: code,
    key: `${row.source}#${row.row}`,
    day: row.day,
    payer: row.name,
    payee: null,
    amountCents: row.amountCents,
    category: row.status ? `${row.category} (${row.status})` : row.category,
    filer: row.filer,
    reference: extractReferenceOf(row),
    ...(row.amended !== undefined ? { amended: row.amended } : {}),
    ...(row.amendment !== undefined ? { amendment: row.amendment } : {}),
    jurisdiction: meta.jurisdiction,
    jurisdictionLevel: meta.jurisdictionLevel,
    stateCode: meta.stateCode,
    recordKind: mapExtractKind(row.kind),
    publisher: meta.publisher,
    datasetId: row.source,
    retrieved: retrievedDay,
    url: source.url,
    sourceSha256: source.sha256,
  };
}

/**
 * Validates and normalizes a reviewed state extract produced by `scripts/finance/more_states.py`
 * (`CT`, `NE`, or `CO` loans) with an explicit `review` approval stamp.
 */
export function parseReviewedStateExtract(input: unknown): ParsedReviewedCollection {
  const edition = ReviewedStateExtractEditionSchema.parse(input);
  const rows = decodeRows(edition.records, StateExtractRawRowSchema);
  if (rows.length !== edition.count) {
    throw new Error(`Expected ${edition.count} records for ${edition.state}, found ${rows.length}`);
  }
  const meta = STATE_EXTRACT_JURISDICTION[edition.state];
  const code = edition.state === 'CO' ? 'CO-LOANS' : edition.state;
  const retrievedDay = edition.retrieved.slice(0, 10);
  const seen = new Set<string>();
  const periods = new Set<string>();
  const normalized: FilterablePayment[] = [];

  for (const row of rows) {
    const source = edition.sources[row.source];
    if (!source) throw new Error(`Unknown source file ${row.source} in ${edition.state}`);
    const item = normalizeExtractRow(row, source, meta, code, retrievedDay);
    if (seen.has(item.key)) throw new Error(`Duplicate extract row ${item.key}`);
    seen.add(item.key);
    periods.add(row.day.slice(0, 7));
    normalized.push(item);
  }

  const sortedPeriods = [...periods].sort((a, b) => b.localeCompare(a));
  const sourceEntries = Object.entries(edition.sources);
  return {
    code,
    review: edition.review,
    rows: normalized,
    coverage: {
      source: code,
      label: meta.label,
      jurisdiction: meta.jurisdiction,
      jurisdictionLevel: meta.jurisdictionLevel,
      stateCode: meta.stateCode,
      publisher: meta.publisher,
      publisherUrl: sourceEntries[0]?.[1].url ?? '',
      periodCoverage: `${edition.edition} reporting-year archive`,
      retrieved: retrievedDay,
      availablePeriods: sortedPeriods,
      knownEntryCount: normalized.length,
      feeds: sourceEntries.flatMap(([name, info]) =>
        extractFeeds(code, name, info.count, normalized),
      ),
      omittedFields: [...meta.omittedFields],
      caveat: meta.caveat,
      staticAvailable: true,
    },
  };
}

export function queryReviewedCollection(
  collection: ParsedReviewedCollection,
  options: PaymentFilterCriteria & { sort?: PaymentSort; offset?: number; pageSize?: number } = {},
) {
  const sort = options.sort ?? 'date_desc';
  const offset = options.offset ?? 0;
  const pageSize = options.pageSize ?? 25;
  const compiled = compilePaymentFilter(options);
  const matched = collection.rows.filter((row) => matchesCompiledFilter(row, compiled));
  matched.sort(comparePayments(sort));
  const end = offset + pageSize;
  return {
    items: matched.slice(offset, end),
    next: matched.length > end ? end : null,
    total: matched.length,
    scannedPeriods: collection.coverage.availablePeriods,
    coverage: collection.coverage,
  };
}

/**
 * Explicitly committed, human-reviewed city/state collection editions. Empty until a reviewed
 * collection artifact is promoted via Git review — never auto-populated from unreviewed runs.
 */
export const REVIEWED_COLLECTION_EDITIONS: Readonly<Record<string, () => Promise<unknown>>> =
  Object.freeze({});
