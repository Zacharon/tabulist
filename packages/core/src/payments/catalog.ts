import { z } from 'zod';

export const JurisdictionLevelSchema = z.enum([
  'federal',
  'state',
  'city',
  'city_and_county',
  'county',
  'other',
]);
export type JurisdictionLevel = z.infer<typeof JurisdictionLevelSchema>;

export const PaymentRecordKindSchema = z.enum([
  'contribution',
  'expenditure',
  'receipt',
  'disbursement',
  'loan',
  'loan_payment',
]);
export type PaymentRecordKind = z.infer<typeof PaymentRecordKindSchema>;

export const PaymentSortSchema = z.enum(['date_desc', 'date_asc', 'amount_desc', 'amount_asc']);
export type PaymentSort = z.infer<typeof PaymentSortSchema>;

export const PaymentAmountSignSchema = z.enum(['all', 'positive', 'negative']);
export type PaymentAmountSign = z.infer<typeof PaymentAmountSignSchema>;

export const PaymentAmendmentStatusSchema = z.enum(['all', 'original', 'amended', 'correction']);
export type PaymentAmendmentStatus = z.infer<typeof PaymentAmendmentStatusSchema>;

export const PublishedPaymentSourceSchema = z.enum(['FEC', 'WA', 'NY', 'HI', 'CO']);
export type PublishedPaymentSource = z.infer<typeof PublishedPaymentSourceSchema>;

export const PublishedPaymentFeedSchema = z.enum(['FEC', 'WA', 'NY', 'HI', 'HI-PAC', 'CO']);
export type PublishedPaymentFeed = z.infer<typeof PublishedPaymentFeedSchema>;

export const ReviewedPaymentPeriodSchema = z.enum(['2026-10', '2026-11']);
export type ReviewedPaymentPeriod = z.infer<typeof ReviewedPaymentPeriodSchema>;

/** Ordered newest first so searches walk recent months before loading older files. */
export const REVIEWED_PERIODS = [
  '2026-11',
  '2026-10',
] as const satisfies readonly ReviewedPaymentPeriod[];

export const PaymentFeedSummarySchema = z.object({
  feed: z.string(),
  label: z.string(),
  recordKind: PaymentRecordKindSchema,
  datasetId: z.string(),
  entryCount: z.int().min(0).nullable(),
});
export type PaymentFeedSummary = z.infer<typeof PaymentFeedSummarySchema>;

export const PaymentCoverageSchema = z.object({
  source: z.string(),
  label: z.string(),
  jurisdiction: z.string(),
  jurisdictionLevel: JurisdictionLevelSchema,
  stateCode: z.string().nullable(),
  publisher: z.string(),
  publisherUrl: z.string(),
  periodCoverage: z.string(),
  retrieved: z.string().nullable(),
  availablePeriods: z.array(z.string()),
  knownEntryCount: z.int().min(0).nullable(),
  feeds: z.array(PaymentFeedSummarySchema),
  omittedFields: z.array(z.string()),
  caveat: z.string(),
  staticAvailable: z.boolean(),
});
export type PaymentCoverage = z.infer<typeof PaymentCoverageSchema>;

export interface PublishedFeedMeta {
  feed: PublishedPaymentFeed;
  label: string;
  recordKind: PaymentRecordKind;
  datasetId: string;
  countsByPeriod: Partial<Record<ReviewedPaymentPeriod, number>> | null;
  totalKnown: number | null;
}

export interface PublishedSourceMeta {
  source: PublishedPaymentSource;
  label: string;
  jurisdiction: string;
  jurisdictionLevel: JurisdictionLevel;
  stateCode: string | null;
  publisher: string;
  publisherUrl: string;
  periodCoverage: string;
  retrieved: string | null;
  availablePeriods: readonly string[];
  feeds: readonly PublishedFeedMeta[];
  omittedFields: readonly string[];
  caveat: string;
  staticAvailable: boolean;
}

/**
 * Exact reviewed coverage for the editions currently committed in Git and served by payments.list.
 * Counts match the actual committed JSON editions (Oct-Nov 2026, retrieved 2026-12-15).
 */
export const PUBLISHED_SOURCES: Record<PublishedPaymentSource, PublishedSourceMeta> = {
  FEC: {
    source: 'FEC',
    label: 'Federal contributions',
    jurisdiction: 'United States (Federal)',
    jurisdictionLevel: 'federal',
    stateCode: null,
    publisher: 'Federal Election Commission',
    publisherUrl:
      'https://www.fec.gov/campaign-finance-data/contributions-committees-candidates-file-description/',
    periodCoverage: '2026 election cycle (loaded committee-to-candidate filings)',
    retrieved: null,
    availablePeriods: ['2026-11', '2026-10'],
    feeds: [
      {
        feed: 'FEC',
        label: 'Committee contributions to candidates (pas2)',
        recordKind: 'contribution',
        datasetId: 'pas2',
        countsByPeriod: null,
        totalKnown: null,
      },
    ],
    omittedFields: [
      'Individual donor contributions (committee-to-candidate transfers only)',
      'Operating vendor disbursements',
    ],
    caveat:
      'Direct (24K) and in-kind (24Z) committee contributions to federal candidates, including negative adjustments. Entries are individual filings, not reconciled net totals.',
    staticAvailable: false,
  },
  WA: {
    source: 'WA',
    label: 'Washington',
    jurisdiction: 'Washington',
    jurisdictionLevel: 'state',
    stateCode: 'WA',
    publisher: 'Washington Public Disclosure Commission',
    publisherUrl: 'https://data.wa.gov/d/tijg-9zyp',
    periodCoverage: 'October and November 2026',
    retrieved: '2026-12-15',
    availablePeriods: ['2026-11', '2026-10'],
    feeds: [
      {
        feed: 'WA',
        label: 'Candidate and committee expenditures',
        recordKind: 'expenditure',
        datasetId: 'tijg-9zyp',
        countsByPeriod: { '2026-11': 4593, '2026-10': 12737 },
        totalKnown: 17330,
      },
    ],
    omittedFields: ['Street addresses and contact details'],
    caveat:
      'Includes grouped expenses, reimbursements, refunds, transfers and adjustments. Entries are filing rows, not unique vendors or net spending.',
    staticAvailable: true,
  },
  NY: {
    source: 'NY',
    label: 'New York',
    jurisdiction: 'New York',
    jurisdictionLevel: 'state',
    stateCode: 'NY',
    publisher: 'New York State Board of Elections',
    publisherUrl: 'https://data.ny.gov/d/ajsb-8pni',
    periodCoverage: 'October and November 2026',
    retrieved: '2026-12-15',
    availablePeriods: ['2026-11', '2026-10'],
    feeds: [
      {
        feed: 'NY',
        label: 'Expenditures/Payments with a populated entity name',
        recordKind: 'expenditure',
        datasetId: 'ajsb-8pni',
        countsByPeriod: { '2026-11': 8183, '2026-10': 17745 },
        totalKnown: 25928,
      },
    ],
    omittedFields: [
      'Street addresses and contact details',
      'Expenditures without a populated entity name',
    ],
    caveat:
      'Covers Expenditures/Payments with a populated entity name only. Rows can include refunds, transfers and corrections; do not sum entries as net spending.',
    staticAvailable: true,
  },
  HI: {
    source: 'HI',
    label: 'Hawaii',
    jurisdiction: 'Hawaii',
    jurisdictionLevel: 'state',
    stateCode: 'HI',
    publisher: 'Hawaii Campaign Spending Commission',
    publisherUrl: 'https://hicscdata.hawaii.gov/d/3maa-4fgr',
    periodCoverage: 'October and November 2026',
    retrieved: '2026-12-15',
    availablePeriods: ['2026-11', '2026-10'],
    feeds: [
      {
        feed: 'HI',
        label: 'Candidate expenditures',
        recordKind: 'expenditure',
        datasetId: '3maa-4fgr',
        countsByPeriod: { '2026-11': 434, '2026-10': 2213 },
        totalKnown: 2647,
      },
      {
        feed: 'HI-PAC',
        label: 'Noncandidate committee expenditures',
        recordKind: 'expenditure',
        datasetId: 'riiu-7d4b',
        countsByPeriod: { '2026-11': 38, '2026-10': 905 },
        totalKnown: 943,
      },
    ],
    omittedFields: ['Street addresses and contact details'],
    caveat:
      'Combines candidate expenditures (HI) and noncandidate committee expenditures (HI-PAC). Rows can include adjustments and transfers; do not sum as net spending.',
    staticAvailable: true,
  },
  CO: {
    source: 'CO',
    label: 'Colorado',
    jurisdiction: 'Colorado',
    jurisdictionLevel: 'state',
    stateCode: 'CO',
    publisher: 'Colorado Secretary of State (TRACER)',
    publisherUrl: 'https://tracer.sos.colorado.gov/PublicSite/DataDownload.aspx',
    periodCoverage: 'October and November 2026 (2026 TRACER archive)',
    retrieved: '2026-12-15',
    availablePeriods: ['2026-11', '2026-10'],
    feeds: [
      {
        feed: 'CO',
        label: 'Committee expenditures (filer and category)',
        recordKind: 'expenditure',
        datasetId: '2026_ExpenditureData.csv',
        countsByPeriod: null,
        totalKnown: 16764,
      },
    ],
    omittedFields: ['Recipient names and addresses'],
    caveat:
      'Archive year and transaction year can differ. Amended entries remain visible alongside corrections; never sum original and corrected rows as net spending.',
    staticAvailable: true,
  },
};

export interface CollectedPendingSource {
  code: string;
  jurisdiction: string;
  jurisdictionLevel: JurisdictionLevel;
  stateCode: string;
  publisher: string;
  publisherUrl: string;
  collector: 'scripts/finance/cities.py' | 'scripts/finance/more_states.py';
  scope: string;
  published: false;
  status: 'collected_pending_review';
}

/**
 * Municipal and state finance feeds with repo collectors that are NOT yet reviewed and committed
 * for public publication. Listed transparently so coverage gaps stay visible and no unreviewed
 * data is published.
 */
export const COLLECTED_PENDING_SOURCES: readonly CollectedPendingSource[] = [
  {
    code: 'LA',
    jurisdiction: 'Los Angeles, CA',
    jurisdictionLevel: 'city',
    stateCode: 'CA',
    publisher: 'Los Angeles City Ethics Commission (LA Open Data)',
    publisherUrl: 'https://data.lacity.org/d/m6g2-gc6c',
    collector: 'scripts/finance/cities.py',
    scope: 'City candidate and officeholder CA460 Schedule A contributions and expenditures',
    published: false,
    status: 'collected_pending_review',
  },
  {
    code: 'OAK',
    jurisdiction: 'Oakland, CA',
    jurisdictionLevel: 'city',
    stateCode: 'CA',
    publisher: 'City of Oakland Public Ethics Commission',
    publisherUrl: 'https://data.oaklandca.gov/d/3xq4-ermg',
    collector: 'scripts/finance/cities.py',
    scope: 'E-filed Form 460 Schedule A contributions and Schedule E expenditures ($100+)',
    published: false,
    status: 'collected_pending_review',
  },
  {
    code: 'SF',
    jurisdiction: 'San Francisco, CA',
    jurisdictionLevel: 'city_and_county',
    stateCode: 'CA',
    publisher: 'San Francisco Ethics Commission (DataSF)',
    publisherUrl: 'https://data.sf.gov/d/pitq-e56w',
    collector: 'scripts/finance/cities.py',
    scope:
      'Consolidated city and county itemized Schedule A contributions and Schedule E expenditures',
    published: false,
    status: 'collected_pending_review',
  },
  {
    code: 'NYC',
    jurisdiction: 'New York City, NY',
    jurisdictionLevel: 'city',
    stateCode: 'NY',
    publisher: 'New York City Campaign Finance Board',
    publisherUrl: 'https://data.cityofnewyork.us/d/rjkp-yttg',
    collector: 'scripts/finance/cities.py',
    scope: 'Regular campaign Schedule ABC contributions and Schedule F expenditures',
    published: false,
    status: 'collected_pending_review',
  },
  {
    code: 'CT',
    jurisdiction: 'Connecticut',
    jurisdictionLevel: 'state',
    stateCode: 'CT',
    publisher: 'Connecticut State Elections Enforcement Commission (eCRIS)',
    publisherUrl: 'https://seec.ct.gov/Portal/eCRIS/CurPreYears',
    collector: 'scripts/finance/more_states.py',
    scope: '2026 party, PAC, candidate and exploratory committee receipts and disbursements',
    published: false,
    status: 'collected_pending_review',
  },
  {
    code: 'NE',
    jurisdiction: 'Nebraska',
    jurisdictionLevel: 'state',
    stateCode: 'NE',
    publisher: 'Nebraska Accountability and Disclosure Commission',
    publisherUrl: 'https://nadc-e.nebraska.gov/PublicSite/DataDownload.aspx',
    collector: 'scripts/finance/more_states.py',
    scope: '2026 contribution, loan and expenditure extracts (some disclosures omit amount)',
    published: false,
    status: 'collected_pending_review',
  },
  {
    code: 'CO-LOANS',
    jurisdiction: 'Colorado',
    jurisdictionLevel: 'state',
    stateCode: 'CO',
    publisher: 'Colorado Secretary of State (TRACER)',
    publisherUrl: 'https://tracer.sos.colorado.gov/PublicSite/DataDownload.aspx',
    collector: 'scripts/finance/more_states.py',
    scope: '2026 TRACER loan records and loan payments (separate from expenditures)',
    published: false,
    status: 'collected_pending_review',
  },
];

export function knownCountFor(
  source: PublishedPaymentSource,
  month?: ReviewedPaymentPeriod,
  feed?: PublishedPaymentFeed,
): number | null {
  const meta = PUBLISHED_SOURCES[source];
  const matchingFeeds = feed ? meta.feeds.filter((f) => f.feed === feed) : meta.feeds;
  if (matchingFeeds.length === 0) return 0;
  let sum = 0;
  for (const item of matchingFeeds) {
    if (month) {
      const count = item.countsByPeriod?.[month];
      if (count === undefined) return null;
      sum += count;
    } else {
      if (item.totalKnown === null) return null;
      sum += item.totalKnown;
    }
  }
  return sum;
}

export function feedMetaFor(
  source: PublishedPaymentSource,
  feed: string,
): PublishedFeedMeta | undefined {
  return PUBLISHED_SOURCES[source].feeds.find((f) => f.feed === feed);
}

export function coverageFor(
  source: PublishedPaymentSource,
  options: {
    month?: ReviewedPaymentPeriod;
    feed?: PublishedPaymentFeed;
    retrievedOverride?: string | null;
    knownEntryCountOverride?: number | null;
    caveatOverride?: string;
  } = {},
): PaymentCoverage {
  const meta = PUBLISHED_SOURCES[source];
  const knownEntryCount =
    options.knownEntryCountOverride !== undefined
      ? options.knownEntryCountOverride
      : knownCountFor(source, options.month, options.feed);
  return {
    source: meta.source,
    label: meta.label,
    jurisdiction: meta.jurisdiction,
    jurisdictionLevel: meta.jurisdictionLevel,
    stateCode: meta.stateCode,
    publisher: meta.publisher,
    publisherUrl: meta.publisherUrl,
    periodCoverage: options.month
      ? `${options.month} (${meta.periodCoverage})`
      : meta.periodCoverage,
    retrieved: options.retrievedOverride !== undefined ? options.retrievedOverride : meta.retrieved,
    availablePeriods: [...meta.availablePeriods],
    knownEntryCount,
    feeds: meta.feeds.map((f) => ({
      feed: f.feed,
      label: f.label,
      recordKind: f.recordKind,
      datasetId: f.datasetId,
      entryCount: options.month ? (f.countsByPeriod?.[options.month] ?? null) : f.totalKnown,
    })),
    omittedFields: [...meta.omittedFields],
    caveat: options.caveatOverride ?? meta.caveat,
    staticAvailable: meta.staticAvailable,
  };
}
