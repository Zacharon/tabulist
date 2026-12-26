import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import {
  activeFilterChips,
  CATEGORY_SUGGESTIONS,
  PAYMENT_PERIOD_OPTIONS,
  PAYMENT_SORT_OPTIONS,
  PAYMENT_SOURCE_OPTIONS,
  type PaymentsQueryState,
} from '@/lib/payments';

interface PaymentFilterBarProps {
  state: PaymentsQueryState;
  staticBuild: boolean;
  hasAdvancedFilters: boolean;
}

export function PaymentFilterBar({
  state,
  staticBuild,
  hasAdvancedFilters,
}: PaymentFilterBarProps) {
  const sources = PAYMENT_SOURCE_OPTIONS.filter((s) => !staticBuild || s.staticAvailable);
  const categories = CATEGORY_SUGGESTIONS[state.source] ?? [];
  const chips = activeFilterChips(state);
  const formKey = JSON.stringify(state);

  return (
    <div className="mt-6">
      <form key={formKey} action="/payments" className="bg-accent-wash p-4">
        <div className="grid gap-3 md:grid-cols-[1.1fr_1.4fr_0.9fr_1.1fr_auto] md:items-end">
          <label className="min-w-0 text-sm font-semibold">
            Jurisdiction / source
            <select
              name="source"
              defaultValue={state.source}
              className="field mt-1 block h-11 w-full bg-surface text-base font-normal"
            >
              {sources.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-0 text-sm font-semibold">
            Search filer, recipient, category or ID
            <input
              className="field mt-1 block h-11 w-full bg-surface text-base font-normal"
              name="q"
              type="search"
              maxLength={100}
              placeholder={
                state.source === 'CO' ? 'Committee, category or record ID' : 'Name, vendor or ID'
              }
              defaultValue={state.q}
            />
          </label>
          <label className="min-w-0 text-sm font-semibold">
            Period
            <select
              className="field mt-1 block h-11 w-full bg-surface text-base font-normal"
              name="month"
              defaultValue={state.month}
            >
              {PAYMENT_PERIOD_OPTIONS.map(([value, label]) => (
                <option key={value || 'all'} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-0 text-sm font-semibold">
            Order by
            <select
              className="field mt-1 block h-11 w-full bg-surface text-base font-normal"
              name="sort"
              defaultValue={state.sort}
            >
              {PAYMENT_SORT_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn btn-primary h-11 px-5">
            Search
          </button>
        </div>

        <details className="group mt-3" open={hasAdvancedFilters}>
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-accent [&::-webkit-details-marker]:hidden">
            More filters (filer, recipient, category, amount, adjustments)
            <ChevronDown
              aria-hidden="true"
              strokeWidth={1.75}
              className="size-4 group-open:rotate-180"
            />
          </summary>
          <div className="mt-2 grid gap-3 pb-1 sm:grid-cols-2 lg:grid-cols-3">
            <label className="min-w-0 text-sm font-semibold">
              Filer / payer name or ID
              <input
                className="field mt-1 block h-11 w-full bg-surface text-base font-normal"
                name="payer"
                type="search"
                maxLength={100}
                defaultValue={state.payer}
                placeholder="Committee or candidate filer"
              />
            </label>
            <label className="min-w-0 text-sm font-semibold">
              {state.source === 'FEC' ? 'Recipient candidate or ID' : 'Recipient / payee or ref'}
              <input
                className="field mt-1 block h-11 w-full bg-surface text-base font-normal"
                name="payee"
                type="search"
                maxLength={100}
                defaultValue={state.payee}
                placeholder={
                  state.source === 'CO' ? 'Omitted in Colorado TRACER' : 'Vendor, campaign or ID'
                }
              />
            </label>
            <label className="min-w-0 text-sm font-semibold">
              Category or filing type
              <input
                className="field mt-1 block h-11 w-full bg-surface text-base font-normal"
                name="category"
                type="search"
                maxLength={120}
                list="payment-category-suggestions"
                defaultValue={state.category}
                placeholder={
                  state.source === 'FEC' ? '24K, 24Z, direct, in-kind' : 'e.g. Advertising'
                }
              />
              {categories.length > 0 ? (
                <datalist id="payment-category-suggestions">
                  {categories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              ) : null}
            </label>
            <label className="min-w-0 text-sm font-semibold">
              Amount direction
              <select
                className="field mt-1 block h-11 w-full bg-surface text-base font-normal"
                name="amountSign"
                defaultValue={state.amountSign || 'all'}
              >
                <option value="all">All entries (including adjustments)</option>
                <option value="positive">Positive entries only</option>
                <option value="negative">Negative adjustments only</option>
              </select>
            </label>
            <label className="min-w-0 text-sm font-semibold">
              Minimum amount (USD)
              <input
                className="field mt-1 block h-11 w-full bg-surface text-base font-normal num"
                name="minDollars"
                type="text"
                inputMode="decimal"
                maxLength={20}
                defaultValue={state.minDollars}
                placeholder="e.g. 500 or -100"
              />
            </label>
            <label className="min-w-0 text-sm font-semibold">
              Maximum amount (USD)
              <input
                className="field mt-1 block h-11 w-full bg-surface text-base font-normal num"
                name="maxDollars"
                type="text"
                inputMode="decimal"
                maxLength={20}
                defaultValue={state.maxDollars}
                placeholder="e.g. 10000"
              />
            </label>
            {state.source === 'HI' ? (
              <label className="min-w-0 text-sm font-semibold">
                Hawaii committee type
                <select
                  className="field mt-1 block h-11 w-full bg-surface text-base font-normal"
                  name="feed"
                  defaultValue={state.feed}
                >
                  <option value="">All Hawaii feeds (candidates + committees)</option>
                  <option value="HI">Candidate committees (HI)</option>
                  <option value="HI-PAC">Noncandidate committees (HI-PAC)</option>
                </select>
              </label>
            ) : null}
            {state.source === 'CO' ? (
              <label className="min-w-0 text-sm font-semibold">
                Colorado amendment status
                <select
                  className="field mt-1 block h-11 w-full bg-surface text-base font-normal"
                  name="amendmentStatus"
                  defaultValue={state.amendmentStatus || 'all'}
                >
                  <option value="all">All entries</option>
                  <option value="original">Unamended entries only</option>
                  <option value="amended">Amended originals only</option>
                  <option value="correction">Corrections only</option>
                </select>
              </label>
            ) : null}
          </div>
          <p className="mt-2 text-xs text-ink-2">
            Signed dollar bounds apply to each filing entry. Entries are never summed across
            adjustments or amendments.
          </p>
        </details>
      </form>

      {chips.length > 0 ? (
        <nav aria-label="Active filters" className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-ink-2">Active filters:</span>
          {chips.map((chip) => (
            <Link
              key={chip.key}
              href={chip.removeHref}
              className="inline-flex min-h-9 items-center gap-1.5 border border-control bg-surface px-2.5 py-1 text-ink hover:bg-sunk"
              title={`Remove ${chip.label}`}
            >
              <span>{chip.label}</span>
              <span aria-hidden="true" className="text-ink-3">
                ×
              </span>
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
