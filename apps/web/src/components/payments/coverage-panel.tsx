import type { CapabilityOutput } from '@civic-ledger/core';
import Link from 'next/link';
import { safeHref } from '@/lib/format';
import {
  jurisdictionLevelLabel,
  PAYMENT_SOURCE_OPTIONS,
  PENDING_COLLECTION_SOURCES,
} from '@/lib/payments';

type PaymentCoverage = CapabilityOutput<'payments.list'>['coverage'];

interface PaymentCoveragePanelProps {
  coverage: PaymentCoverage;
  staticBuild: boolean;
}

export function PaymentCoveragePanel({ coverage, staticBuild }: PaymentCoveragePanelProps) {
  const publisherHref = safeHref(coverage.publisherUrl);

  return (
    <section
      aria-labelledby="payment-coverage-heading"
      className="mt-10 border-t-2 border-ink pt-6"
    >
      <h2 id="payment-coverage-heading" className="section-title">
        Sources, provenance and coverage
      </h2>
      <div className="mt-3 max-w-4xl space-y-3 text-sm text-ink-2">
        <p>
          <strong className="text-ink">Active source:</strong> {coverage.label} (
          {coverage.jurisdiction} · {jurisdictionLevelLabel(coverage.jurisdictionLevel)}) from{' '}
          {publisherHref ? (
            <a className="link" href={publisherHref} rel="noreferrer">
              {coverage.publisher} ↗
            </a>
          ) : (
            coverage.publisher
          )}
          . Covers {coverage.periodCoverage}
          {coverage.retrieved ? `, retrieved ${coverage.retrieved}` : ''}.
        </p>
        <p>{coverage.caveat}</p>
        {coverage.omittedFields.length > 0 ? (
          <p>
            <strong className="text-ink">Omitted from this feed:</strong>{' '}
            {coverage.omittedFields.join('; ')}.
          </p>
        ) : null}
        <p>
          No payment establishes how a person voted, why they acted or whether a commitment was
          kept. A missing entry does not establish zero spending or zero contributions.
        </p>
      </div>

      <details className="mt-5 border-t border-rule py-3 text-sm">
        <summary className="cursor-pointer font-semibold text-accent">
          Published campaign payment editions (Federal + 4 reviewed states)
        </summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[38rem] text-left text-sm">
            <thead>
              <tr className="border-b border-control text-ink-2">
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Jurisdiction
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Publisher
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Period
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Coverage
                </th>
                <th scope="col" className="py-2 font-semibold">
                  Limits
                </th>
              </tr>
            </thead>
            <tbody>
              {PAYMENT_SOURCE_OPTIONS.map((opt) => {
                const href = safeHref(opt.publisherUrl);
                return (
                  <tr key={opt.code} className="border-b border-rule align-top">
                    <td className="py-2 pr-4 font-semibold text-ink">
                      {!staticBuild || opt.staticAvailable ? (
                        <Link className="link" href={`/payments?source=${opt.code}`}>
                          {opt.label}
                        </Link>
                      ) : (
                        <>
                          {opt.label}{' '}
                          <span className="text-xs font-normal text-ink-3">(live DB only)</span>
                        </>
                      )}
                    </td>
                    <td className="py-2 pr-4 text-ink-2">
                      {href ? (
                        <a className="link" href={href} rel="noreferrer">
                          {opt.publisher} ↗
                        </a>
                      ) : (
                        opt.publisher
                      )}
                    </td>
                    <td className="py-2 pr-4 text-ink-2">{opt.periodLabel}</td>
                    <td className="num py-2 pr-4 text-ink-2">{opt.entryCountLabel}</td>
                    <td className="py-2 text-ink-2">{opt.omittedSummary}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>

      <details className="border-t border-b border-rule py-3 text-sm">
        <summary className="cursor-pointer font-semibold text-accent">
          City and state collections pending review ({PENDING_COLLECTION_SOURCES.length} not yet
          published)
        </summary>
        <p className="mt-2 max-w-3xl text-ink-2">
          These archives are awaiting review. To check a filing now, open the publisher’s records
          below.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[38rem] text-left text-sm">
            <thead>
              <tr className="border-b border-control text-ink-2">
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Jurisdiction
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Level
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Publisher
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Collected scope
                </th>
                <th scope="col" className="py-2 font-semibold">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {PENDING_COLLECTION_SOURCES.map((row) => {
                const href = safeHref(row.publisherUrl);
                return (
                  <tr key={row.code} className="border-b border-rule align-top">
                    <td className="py-2 pr-4 font-semibold text-ink">{row.jurisdiction}</td>
                    <td className="py-2 pr-4 text-ink-2">{row.levelLabel}</td>
                    <td className="py-2 pr-4 text-ink-2">
                      {href ? (
                        <a className="link" href={href} rel="noreferrer">
                          {row.publisher} ↗
                        </a>
                      ) : (
                        row.publisher
                      )}
                    </td>
                    <td className="py-2 pr-4 text-ink-2">{row.scope}</td>
                    <td className="py-2 text-ink-3">Not yet published (pending review)</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>

      <p className="mt-4 text-sm text-ink-2">
        Also check{' '}
        <Link className="link" href="/committees">
          Federal PAC and party summaries
        </Link>{' '}
        and{' '}
        <Link className="link" href="/directory">
          State and local records
        </Link>
        .
      </p>
    </section>
  );
}
