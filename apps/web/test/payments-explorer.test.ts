import { describe, expect, it } from 'vitest';
import {
  activeFilterChips,
  buildPaymentsHref,
  computePageScale,
  formatCentsExact,
  PAYMENT_SOURCE_OPTIONS,
  PENDING_COLLECTION_SOURCES,
  parseDollarsToCents,
  parsePaymentsSearchParams,
  paymentCategoryDisplay,
  resolvePaymentsSource,
} from '../src/lib/payments';

describe('payments explorer UI helpers', () => {
  it('parses human dollar inputs to exact integer cents without float drift', () => {
    expect(parseDollarsToCents(undefined)).toEqual({ ok: true, cents: undefined });
    expect(parseDollarsToCents('')).toEqual({ ok: true, cents: undefined });
    expect(parseDollarsToCents('100')).toEqual({ ok: true, cents: 10000 });
    expect(parseDollarsToCents('$1,250.50')).toEqual({ ok: true, cents: 125050 });
    expect(parseDollarsToCents('-3.04')).toEqual({ ok: true, cents: -304 });
    expect(parseDollarsToCents('−19.99')).toEqual({ ok: true, cents: -1999 });
    expect(parseDollarsToCents('0.1')).toEqual({ ok: true, cents: 10 });

    expect(parseDollarsToCents('1.234').ok).toBe(false);
    expect(parseDollarsToCents('abc').ok).toBe(false);
    for (const raw of ['1,2', '1$2', '$', '1,234,56', '$$3', '1,23.50']) {
      expect(parseDollarsToCents(raw).ok, raw).toBe(false);
      expect(parsePaymentsSearchParams({ minDollars: raw }, true).validationError).toBeTruthy();
    }
    expect(parseDollarsToCents('--5').ok).toBe(false);
  });

  it('formats signed cents with exact decimals and typographic minus', () => {
    expect(formatCentsExact(1000000)).toBe('$10,000.00');
    expect(formatCentsExact(-304)).toBe('−$3.04');
    expect(formatCentsExact(0)).toBe('$0.00');
    expect(formatCentsExact(null)).toBe('Amount unavailable');
  });

  it('resolves default and static-build sources safely', () => {
    expect(resolvePaymentsSource('', false)).toBe('FEC');
    expect(resolvePaymentsSource('FEC', false)).toBe('FEC');
    expect(resolvePaymentsSource('', true)).toBe('WA');
    expect(resolvePaymentsSource('FEC', true)).toBe('WA');
    expect(resolvePaymentsSource('CO', true)).toBe('CO');
    // Invalid sources stay intact so capability validation surfaces an explicit error.
    expect(resolvePaymentsSource('ZZ', true)).toBe('ZZ');
  });

  it('parses search params into capability input, flags advanced filters and validates ranges', () => {
    const parsed = parsePaymentsSearchParams(
      {
        source: 'HI',
        month: '2026-11',
        q: 'ActBlue',
        feed: 'HI-PAC',
        minDollars: '100',
        maxDollars: '5000.25',
        sort: 'amount_desc',
        offset: '25',
      },
      true,
    );
    expect(parsed.validationError).toBeNull();
    expect(parsed.hasAdvancedFilters).toBe(true);
    expect(parsed.capabilityInput).toEqual({
      source: 'HI',
      month: '2026-11',
      q: 'ActBlue',
      feed: 'HI-PAC',
      minAmountCents: 10000,
      maxAmountCents: 500025,
      sort: 'amount_desc',
      offset: 25,
    });

    const inverted = parsePaymentsSearchParams(
      { source: 'WA', minDollars: '500', maxDollars: '100' },
      false,
    );
    expect(inverted.validationError).toContain('less than or equal');

    // Switching away from CO drops stale amendmentStatus; switching away from HI drops stale feed.
    const switched = parsePaymentsSearchParams(
      { source: 'WA', feed: 'HI-PAC', amendmentStatus: 'correction' },
      false,
    );
    expect(switched.capabilityInput).toEqual({ source: 'WA', offset: 0 });
  });

  it('builds clean URLs and one-click filter removal chips', () => {
    const parsed = parsePaymentsSearchParams(
      { source: 'NY', q: 'TD Bank', amountSign: 'negative', sort: 'amount_asc', offset: '50' },
      false,
    );
    const chips = activeFilterChips(parsed.state);
    expect(chips.map((c) => c.key)).toEqual(['q', 'amountSign', 'sort']);
    const removeQ = chips.find((c) => c.key === 'q')?.removeHref;
    expect(removeQ).toBe('/payments?source=NY&amountSign=negative&sort=amount_asc');
    expect(buildPaymentsHref(parsed.state, { offset: 0 })).toBe(
      '/payments?source=NY&q=TD+Bank&amountSign=negative&sort=amount_asc',
    );
  });

  it('scales relative page bars only for opt-in largest-first sort with positive values', () => {
    const rows = [{ amountCents: 25000 }, { amountCents: -500 }, { amountCents: 10000 }];
    expect(computePageScale(rows, 'date_desc')).toBeNull();
    expect(computePageScale(rows, 'amount_asc')).toBeNull();
    expect(computePageScale(rows, 'amount_desc')).toBe(25000);
    expect(computePageScale([{ amountCents: -500 }, { amountCents: 0 }], 'amount_desc')).toBeNull();
  });

  it('maps FEC codes and keeps published vs pending sources distinct', () => {
    expect(paymentCategoryDisplay('FEC', '24K')).toBe('Direct contribution (24K)');
    expect(paymentCategoryDisplay('FEC', '24Z')).toBe('In-kind contribution (24Z)');
    expect(paymentCategoryDisplay('WA', null)).toBe('Category not reported');
    expect(PAYMENT_SOURCE_OPTIONS.filter((s) => s.staticAvailable).map((s) => s.code)).toEqual([
      'CO',
      'HI',
      'NY',
      'WA',
    ]);
    expect(PENDING_COLLECTION_SOURCES.map((s) => s.code)).toEqual([
      'LA',
      'OAK',
      'SF',
      'NYC',
      'CT',
      'NE',
      'CO-LOANS',
    ]);
  });
});
