import type {
  JurisdictionLevel,
  PaymentAmendmentStatus,
  PaymentAmountSign,
  PaymentRecordKind,
  PaymentSort,
} from './catalog';

export interface FilterablePayment {
  feed: string;
  key: string;
  day: string | null;
  payer: string;
  payee: string | null;
  amountCents: number | null;
  category: string | null;
  filer: string | null;
  reference: string | null;
  amended?: boolean;
  amendment?: boolean;
  jurisdiction: string;
  jurisdictionLevel: JurisdictionLevel;
  stateCode: string | null;
  recordKind: PaymentRecordKind;
  publisher: string;
  datasetId: string;
  retrieved: string;
  url: string;
  sourceSha256?: string | null;
}

export interface PaymentFilterCriteria {
  month?: string;
  feed?: string;
  q?: string;
  payer?: string;
  payee?: string;
  category?: string;
  amountSign?: PaymentAmountSign;
  amendmentStatus?: PaymentAmendmentStatus;
  minAmountCents?: number;
  maxAmountCents?: number;
}

export function normalizePaymentText(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function splitQueryTerms(value?: string): string[] {
  if (!value) return [];
  return [...new Set(normalizePaymentText(value).trim().split(/\s+/).filter(Boolean))];
}

function fieldsHoldTerms(fields: readonly (string | null | undefined)[], terms: string[]): boolean {
  if (terms.length === 0) return true;
  const haystack = normalizePaymentText(fields.filter(Boolean).join(' '));
  return terms.every((term) => haystack.includes(term));
}

function matchesAmount(row: FilterablePayment, filter: PaymentFilterCriteria): boolean {
  const { amountCents } = row;
  if (filter.amountSign === 'positive' && (amountCents === null || amountCents <= 0)) return false;
  if (filter.amountSign === 'negative' && (amountCents === null || amountCents >= 0)) return false;
  if (filter.minAmountCents !== undefined) {
    if (amountCents === null || amountCents < filter.minAmountCents) return false;
  }
  if (filter.maxAmountCents !== undefined) {
    if (amountCents === null || amountCents > filter.maxAmountCents) return false;
  }
  return true;
}

function matchesAmendment(row: FilterablePayment, status?: PaymentAmendmentStatus): boolean {
  if (!status || status === 'all') return true;
  if (status === 'amended') return row.amended === true;
  if (status === 'correction') return row.amendment === true;
  return row.amended === false && row.amendment === false;
}

export function hasActiveRowFilters(filter: PaymentFilterCriteria): boolean {
  return Boolean(
    filter.q ||
      filter.payer ||
      filter.payee ||
      filter.category ||
      (filter.amountSign && filter.amountSign !== 'all') ||
      (filter.amendmentStatus && filter.amendmentStatus !== 'all') ||
      filter.minAmountCents !== undefined ||
      filter.maxAmountCents !== undefined,
  );
}

export interface CompiledPaymentFilter {
  criteria: PaymentFilterCriteria;
  qTerms: string[];
  payerTerms: string[];
  payeeTerms: string[];
  categoryTerms: string[];
}

export function compilePaymentFilter(criteria: PaymentFilterCriteria): CompiledPaymentFilter {
  return {
    criteria,
    qTerms: splitQueryTerms(criteria.q),
    payerTerms: splitQueryTerms(criteria.payer),
    payeeTerms: splitQueryTerms(criteria.payee),
    categoryTerms: splitQueryTerms(criteria.category),
  };
}

export function matchesCompiledFilter(
  row: FilterablePayment,
  compiled: CompiledPaymentFilter,
): boolean {
  const { criteria } = compiled;
  if (criteria.month && !row.day?.startsWith(criteria.month)) return false;
  if (criteria.feed && row.feed !== criteria.feed) return false;
  if (!matchesAmount(row, criteria)) return false;
  if (!matchesAmendment(row, criteria.amendmentStatus)) return false;
  if (!fieldsHoldTerms([row.payer, row.filer], compiled.payerTerms)) return false;
  if (!fieldsHoldTerms([row.payee, row.reference], compiled.payeeTerms)) return false;
  if (!fieldsHoldTerms([row.category], compiled.categoryTerms)) return false;
  return fieldsHoldTerms(
    [row.payer, row.payee, row.filer, row.reference, row.key, row.category, row.jurisdiction],
    compiled.qTerms,
  );
}

export function matchesPaymentFilter(
  row: FilterablePayment,
  criteria: PaymentFilterCriteria,
): boolean {
  return matchesCompiledFilter(row, compilePaymentFilter(criteria));
}

function compareDateDesc(a: FilterablePayment, b: FilterablePayment): number {
  const day = (b.day ?? '').localeCompare(a.day ?? '');
  if (day !== 0) return day;
  return a.feed.localeCompare(b.feed) || a.key.localeCompare(b.key);
}

function compareDateAsc(a: FilterablePayment, b: FilterablePayment): number {
  const day = (a.day ?? '9999-99-99').localeCompare(b.day ?? '9999-99-99');
  if (day !== 0) return day;
  return a.feed.localeCompare(b.feed) || a.key.localeCompare(b.key);
}

function compareAmount(a: FilterablePayment, b: FilterablePayment, descending: boolean): number {
  if (a.amountCents === null && b.amountCents === null) return compareDateDesc(a, b);
  if (a.amountCents === null) return 1;
  if (b.amountCents === null) return -1;
  if (a.amountCents !== b.amountCents) {
    return descending ? b.amountCents - a.amountCents : a.amountCents - b.amountCents;
  }
  return compareDateDesc(a, b);
}

export function comparePayments(sort: PaymentSort) {
  return (a: FilterablePayment, b: FilterablePayment): number => {
    switch (sort) {
      case 'date_desc':
        return compareDateDesc(a, b);
      case 'date_asc':
        return compareDateAsc(a, b);
      case 'amount_desc':
        return compareAmount(a, b, true);
      case 'amount_asc':
        return compareAmount(a, b, false);
    }
  };
}
