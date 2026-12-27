import { COLLECTED_PENDING_SOURCES } from '../../../../packages/core/src/payments/catalog';
import { parseNonNegativeInt } from './format';

export type PaymentSourceCode = 'FEC' | 'WA' | 'NY' | 'HI' | 'CO';
export type PaymentSortCode = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';
export type PaymentAmountSignCode = 'all' | 'positive' | 'negative';
export type PaymentAmendmentStatusCode = 'all' | 'original' | 'amended' | 'correction';
export type PaymentFeedCode = 'FEC' | 'WA' | 'NY' | 'HI' | 'HI-PAC' | 'CO';

export interface PaymentSourceOption {
  code: PaymentSourceCode;
  label: string;
  jurisdiction: string;
  levelLabel: string;
  publisher: string;
  publisherUrl: string;
  periodLabel: string;
  retrieved: string | null;
  entryCountLabel: string;
  omittedSummary: string;
  staticAvailable: boolean;
}

export const PAYMENT_SOURCE_OPTIONS: readonly PaymentSourceOption[] = [
  {
    code: 'FEC',
    label: 'Federal contributions',
    jurisdiction: 'United States (Federal)',
    levelLabel: 'Federal',
    publisher: 'Federal Election Commission',
    publisherUrl:
      'https://www.fec.gov/campaign-finance-data/contributions-committees-candidates-file-description/',
    periodLabel: '2026 cycle (loaded pas2)',
    retrieved: null,
    entryCountLabel: 'Database (live / snapshot)',
    omittedSummary: 'Committee-to-candidate transfers only (not individual donors or vendors)',
    staticAvailable: false,
  },
  {
    code: 'CO',
    label: 'Colorado',
    jurisdiction: 'Colorado',
    levelLabel: 'State',
    publisher: 'Colorado Secretary of State (TRACER)',
    publisherUrl: 'https://tracer.sos.colorado.gov/PublicSite/DataDownload.aspx',
    periodLabel: 'Oct–Nov 2026',
    retrieved: '2026-12-15',
    entryCountLabel: '16,764 entries',
    omittedSummary: 'Recipient names and addresses omitted',
    staticAvailable: true,
  },
  {
    code: 'HI',
    label: 'Hawaii',
    jurisdiction: 'Hawaii',
    levelLabel: 'State',
    publisher: 'Hawaii Campaign Spending Commission',
    publisherUrl: 'https://hicscdata.hawaii.gov/d/3maa-4fgr',
    periodLabel: 'Oct–Nov 2026',
    retrieved: '2026-12-15',
    entryCountLabel: '3,590 entries (2,647 candidate · 943 committee)',
    omittedSummary: 'Street addresses and contact details omitted',
    staticAvailable: true,
  },
  {
    code: 'NY',
    label: 'New York',
    jurisdiction: 'New York',
    levelLabel: 'State',
    publisher: 'New York State Board of Elections',
    publisherUrl: 'https://data.ny.gov/d/ajsb-8pni',
    periodLabel: 'Oct–Nov 2026',
    retrieved: '2026-12-15',
    entryCountLabel: '25,928 entries',
    omittedSummary: 'Named-entity expenditures only; contact details omitted',
    staticAvailable: true,
  },
  {
    code: 'WA',
    label: 'Washington',
    jurisdiction: 'Washington',
    levelLabel: 'State',
    publisher: 'Washington Public Disclosure Commission',
    publisherUrl: 'https://data.wa.gov/d/tijg-9zyp',
    periodLabel: 'Oct–Nov 2026',
    retrieved: '2026-12-15',
    entryCountLabel: '17,330 entries',
    omittedSummary: 'Street addresses and contact details omitted',
    staticAvailable: true,
  },
];

export interface PendingCollectionRow {
  code: string;
  jurisdiction: string;
  levelLabel: string;
  publisher: string;
  publisherUrl: string;
  scope: string;
}

/**
 * Municipal and state finance collectors present in the repository whose editions are NOT yet
 * reviewed and committed for public search. Shown honestly so gaps stay visible and no unreviewed
 * data is published.
 */
export const PENDING_COLLECTION_SOURCES: readonly PendingCollectionRow[] =
  COLLECTED_PENDING_SOURCES.map((row) => ({
    ...row,
    levelLabel: jurisdictionLevelLabel(row.jurisdictionLevel),
  }));

export const CATEGORY_SUGGESTIONS: Record<string, readonly string[]> = {
  FEC: ['24K', '24Z'],
  CO: [
    'Advertising',
    'Bank Fees',
    'Consultant & Professional Services',
    'Contributions',
    'Employee Services',
    'Food, Beverages and Meals',
    'Fundraising Expenses',
    'Postage',
    'Printing & Reproduction',
    'Travel & Lodging',
  ],
  HI: [
    'Advertising, Media & Collateral Materials',
    'Bank Charges, Merchant Fees & Adjustments',
    'Contract, Employee & Professional Services',
    'Contribution to Political Party',
    'Events & Activities',
    'Food & Beverages',
    'Printing, Postage, Mailing & Freight',
    'Travel & Lodging',
  ],
  NY: [
    'Bank Fees',
    'Billboard',
    'Bookkeeping',
    'Campaign Consultant',
    'Campaign Literature',
    'Campaign Mailings',
    "Campaign Workers' Salaries",
    'Fundraising',
    'Postage',
    'Print Ads',
  ],
  WA: [
    'Accounting, legal, regulatory compliance, etc.',
    'Bank and payment processing charges',
    'Broadcast/cable TV advertising',
    'Campaign merchandise/paraphernalia',
    'Contribution Refunds',
    'Digital advertising',
    'Fundraising',
    'Management and consulting services',
    'Postage and mail',
    'Printing literature, fliers, etc.',
  ],
};

export const PAYMENT_SORT_OPTIONS: readonly [PaymentSortCode, string][] = [
  ['date_desc', 'Newest date first'],
  ['date_asc', 'Oldest date first'],
  ['amount_desc', 'Largest amount first (opt-in)'],
  ['amount_asc', 'Smallest / adjustments first (opt-in)'],
];

export const PAYMENT_PERIOD_OPTIONS: readonly [string, string][] = [
  ['', 'All available'],
  ['2026-11', 'November 2026'],
  ['2026-10', 'October 2026'],
];

const MINUS = '−';
const exactUsd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Exact currency display preserving cents and using a typographic minus sign. */
export function formatCentsExact(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return 'Amount unavailable';
  const formatted = exactUsd.format(cents / 100);
  return formatted.replace('-', MINUS);
}

/**
 * Parses a human dollar input (e.g. `100`, `$1,250.50`, `-25.05`) into exact integer cents without
 * floating-point rounding drift. Returns `null` when empty, or `{ error }` when malformed.
 */
export function parseDollarsToCents(
  raw: string | undefined,
): { ok: true; cents: number | undefined } | { ok: false; error: string } {
  if (!raw) return { ok: true, cents: undefined };
  const cleaned = raw.trim().replace('−', '-');
  if (!cleaned) return { ok: true, cents: undefined };
  const match = /^(-?)\$?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) {
    return {
      ok: false,
      error: `Enter a dollar amount with at most two decimals (for example 250 or 12.50), not "${raw.trim()}".`,
    };
  }
  const sign = match[1] === '-' ? -1 : 1;
  const whole = Number(match[2]?.replaceAll(',', ''));
  const frac = Number((match[3] ?? '').padEnd(2, '0'));
  const cents = sign * (whole * 100 + frac);
  if (!Number.isSafeInteger(cents) || Math.abs(cents) > 100_000_000_000) {
    return { ok: false, error: 'Dollar amount is outside the supported range.' };
  }
  return { ok: true, cents };
}

export interface PaymentsQueryState {
  source: string;
  month: string;
  q: string;
  payer: string;
  payee: string;
  category: string;
  feed: string;
  amountSign: string;
  amendmentStatus: string;
  minDollars: string;
  maxDollars: string;
  sort: string;
  offset: number;
}

export interface ParsedPaymentsPageParams {
  state: PaymentsQueryState;
  capabilityInput: Record<string, unknown>;
  validationError: string | null;
  hasAdvancedFilters: boolean;
}

function firstString(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
}

export function resolvePaymentsSource(rawSource: string, staticBuild: boolean): string {
  const defaultSource = staticBuild ? 'WA' : 'FEC';
  if (!rawSource) return defaultSource;
  if (staticBuild && rawSource === 'FEC') return defaultSource;
  return rawSource;
}

function validateDollarRange(minDollars: string, maxDollars: string) {
  const parsedMin = parseDollarsToCents(minDollars);
  const parsedMax = parseDollarsToCents(maxDollars);
  if (!parsedMin.ok) {
    return {
      minCents: undefined,
      maxCents: undefined,
      error: `Minimum amount: ${parsedMin.error}`,
    };
  }
  if (!parsedMax.ok) {
    return {
      minCents: undefined,
      maxCents: undefined,
      error: `Maximum amount: ${parsedMax.error}`,
    };
  }
  if (
    parsedMin.cents !== undefined &&
    parsedMax.cents !== undefined &&
    parsedMin.cents > parsedMax.cents
  ) {
    return {
      minCents: parsedMin.cents,
      maxCents: parsedMax.cents,
      error: 'Minimum amount must be less than or equal to maximum amount.',
    };
  }
  return { minCents: parsedMin.cents, maxCents: parsedMax.cents, error: null };
}

const STRING_CAPABILITY_KEYS = ['month', 'q', 'payer', 'payee', 'category', 'feed'] as const;

function toCapabilityInput(
  state: PaymentsQueryState,
  minCents: number | undefined,
  maxCents: number | undefined,
): Record<string, unknown> {
  const input: Record<string, unknown> = { source: state.source, offset: state.offset };
  for (const key of STRING_CAPABILITY_KEYS) {
    if (state[key]) input[key] = state[key];
  }
  if (state.amountSign && state.amountSign !== 'all') input.amountSign = state.amountSign;
  if (state.amendmentStatus && state.amendmentStatus !== 'all') {
    input.amendmentStatus = state.amendmentStatus;
  }
  if (minCents !== undefined) input.minAmountCents = minCents;
  if (maxCents !== undefined) input.maxAmountCents = maxCents;
  if (state.sort !== 'date_desc') input.sort = state.sort;
  return input;
}

export function parsePaymentsSearchParams(
  params: Record<string, string | string[] | undefined>,
  staticBuild: boolean,
): ParsedPaymentsPageParams {
  const source = resolvePaymentsSource(firstString(params.source), staticBuild);
  const state: PaymentsQueryState = {
    source,
    month: firstString(params.month),
    q: firstString(params.q),
    payer: firstString(params.payer),
    payee: firstString(params.payee),
    category: firstString(params.category),
    // Keep source-specific filters only when matching the selected source.
    feed: source === 'HI' ? firstString(params.feed) : '',
    amountSign: firstString(params.amountSign),
    amendmentStatus: source === 'CO' ? firstString(params.amendmentStatus) : '',
    minDollars: firstString(params.minDollars),
    maxDollars: firstString(params.maxDollars),
    sort: firstString(params.sort) || 'date_desc',
    offset: parseNonNegativeInt(params.offset) ?? 0,
  };

  const range = validateDollarRange(state.minDollars, state.maxDollars);
  const capabilityInput = toCapabilityInput(state, range.minCents, range.maxCents);
  const hasAdvancedFilters = Boolean(
    state.payer ||
      state.payee ||
      state.category ||
      state.feed ||
      (state.amountSign && state.amountSign !== 'all') ||
      (state.amendmentStatus && state.amendmentStatus !== 'all') ||
      state.minDollars ||
      state.maxDollars,
  );

  return { state, capabilityInput, validationError: range.error, hasAdvancedFilters };
}

const URL_STRING_KEYS = [
  'source',
  'month',
  'q',
  'payer',
  'payee',
  'category',
  'feed',
  'minDollars',
  'maxDollars',
] as const;

export function buildPaymentsHref(
  state: PaymentsQueryState,
  overrides: Partial<PaymentsQueryState> = {},
): string {
  const next: PaymentsQueryState = { ...state, ...overrides };
  const params = new URLSearchParams();
  for (const key of URL_STRING_KEYS) {
    if (next[key]) params.set(key, next[key]);
  }
  if (next.amountSign && next.amountSign !== 'all') params.set('amountSign', next.amountSign);
  if (next.amendmentStatus && next.amendmentStatus !== 'all') {
    params.set('amendmentStatus', next.amendmentStatus);
  }
  if (next.sort && next.sort !== 'date_desc') params.set('sort', next.sort);
  if (next.offset > 0) params.set('offset', String(next.offset));
  const qs = params.toString();
  return qs ? `/payments?${qs}` : '/payments';
}

export interface ActiveFilterChip {
  key: keyof PaymentsQueryState;
  label: string;
  removeHref: string;
}

const CHIP_DESCRIPTORS: readonly [
  keyof PaymentsQueryState,
  (s: PaymentsQueryState) => string | null,
][] = [
  ['month', (s) => (s.month ? `Period: ${s.month}` : null)],
  ['q', (s) => (s.q ? `Search: ${s.q}` : null)],
  ['payer', (s) => (s.payer ? `Filer: ${s.payer}` : null)],
  ['payee', (s) => (s.payee ? `Recipient: ${s.payee}` : null)],
  ['category', (s) => (s.category ? `Category: ${s.category}` : null)],
  [
    'feed',
    (s) => (s.feed ? `Feed: ${s.feed === 'HI-PAC' ? 'HI noncandidate committees' : s.feed}` : null),
  ],
  [
    'amountSign',
    (s) =>
      s.amountSign === 'positive'
        ? 'Positive amounts only'
        : s.amountSign === 'negative'
          ? 'Negative adjustments only'
          : null,
  ],
  [
    'amendmentStatus',
    (s) =>
      s.amendmentStatus && s.amendmentStatus !== 'all'
        ? `Filing status: ${s.amendmentStatus}`
        : null,
  ],
  ['minDollars', (s) => (s.minDollars ? `Min: $${s.minDollars}` : null)],
  ['maxDollars', (s) => (s.maxDollars ? `Max: $${s.maxDollars}` : null)],
  [
    'sort',
    (s) => {
      if (s.sort === 'date_desc') return null;
      const label = PAYMENT_SORT_OPTIONS.find(([code]) => code === s.sort)?.[1] ?? s.sort;
      return `Order: ${label}`;
    },
  ],
];

export function activeFilterChips(state: PaymentsQueryState): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];
  for (const [key, describe] of CHIP_DESCRIPTORS) {
    const label = describe(state);
    if (!label) continue;
    chips.push({
      key,
      label,
      removeHref: buildPaymentsHref(state, { [key]: key === 'sort' ? 'date_desc' : '', offset: 0 }),
    });
  }
  return chips;
}

/**
 * Largest positive amount on the displayed page for opt-in `amount_desc` relative bars.
 * Returns null for all other sorts or when no positive amounts appear on the page.
 */
export function computePageScale(
  items: readonly { amountCents: number | null }[],
  sort: string,
): number | null {
  if (sort !== 'amount_desc') return null;
  let largest = 0;
  for (const item of items) {
    if (item.amountCents !== null && item.amountCents > largest) largest = item.amountCents;
  }
  return largest > 0 ? largest : null;
}

export function jurisdictionLevelLabel(level: string): string {
  switch (level) {
    case 'federal':
      return 'Federal';
    case 'state':
      return 'State';
    case 'city':
      return 'City';
    case 'city_and_county':
      return 'City and county';
    case 'county':
      return 'County';
    default:
      return 'Other';
  }
}

export function recordKindLabel(kind: string): string {
  switch (kind) {
    case 'contribution':
      return 'Contribution';
    case 'expenditure':
      return 'Expenditure';
    case 'receipt':
      return 'Receipt';
    case 'disbursement':
      return 'Disbursement';
    case 'loan':
      return 'Loan';
    case 'loan_payment':
      return 'Loan payment';
    default:
      return kind;
  }
}

export function paymentCategoryDisplay(feed: string, category: string | null): string {
  if (!category) return 'Category not reported';
  if (feed === 'FEC') {
    if (category === '24K') return 'Direct contribution (24K)';
    if (category === '24Z') return 'In-kind contribution (24Z)';
  }
  return category;
}
