import type { Metadata } from 'next';
import Link from 'next/link';
import { formatCents, formatDate, formatShare, safeHref } from '@/lib/format';
import { runCountRows } from '@/lib/run-counts';
import { read } from '@/server/capabilities';

export const metadata: Metadata = {
  title: 'Sources',
  description:
    'Every data source with its terms, when it was last checked and last changed, and the period its data covers.',
};

const STATUS_LABEL = {
  running: 'Running',
  succeeded: 'Succeeded',
  failed: 'Failed',
  partial: 'Partial',
} as const;

// Lead with the reader's question. The full publisher name and source link follow below.
const TOPICS: Record<string, string> = {
  'census-boundaries': 'District maps',
  'congress-legislators': 'Members and terms',
  curated: 'House winners and reference data',
  'fec-bulk': 'Campaign finance',
  'govinfo-billstatus': 'Bill actions',
  'member-photos': 'Member portraits',
  voteview: 'Roll-call votes',
};

export default async function SourcesPage() {
  const status = await read('sources.status', {});
  const coding = status.coverage.industryCoding;
  // Put the periods readers can compare together, ahead of sources without a reporting date.
  const byPeriod = status.sources.toSorted(
    (a, b) =>
      Number(a.freshness.coverageThrough === null) - Number(b.freshness.coverageThrough === null),
  );

  return (
    <div className="page-frame pt-8 sm:pt-10 [&>*]:max-w-5xl">
      <header className="max-w-3xl">
        <h1 className="page-title">Sources</h1>
        <p className="mt-3 max-w-prose text-ink-2">
          Follow a figure back to its publisher. Each source lists when Tabulist checked it, when
          its records changed and what period they cover.
        </p>
      </header>

      <dl className="mt-8 grid gap-x-10 gap-y-4 border-y border-ink py-5 sm:grid-cols-3">
        <div>
          <dt className="text-sm text-ink-2">Tables last rebuilt</dt>
          <dd
            className="mt-1 text-lg font-semibold"
            data-refreshed
            data-value={JSON.stringify(status.readModelRefreshedAt)}
          >
            {formatDate(status.readModelRefreshedAt) ?? 'Not yet'}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-ink-2">Sources</dt>
          <dd
            className="num mt-1 text-lg font-semibold"
            data-source-count
            data-value={JSON.stringify(status.sources.length)}
          >
            {status.sources.length}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-ink-2">PAC dollars coded to an industry</dt>
          <dd
            className="mt-1 text-lg font-semibold"
            data-coverage
            data-value={JSON.stringify([coding.coverage, coding.codedCents, coding.totalCents])}
          >
            {formatShare(coding.coverage, 1) ?? 'No PAC data'}
            {coding.totalCents > 0 ? (
              <span className="block text-sm font-normal text-ink-2">
                <span className="num">{formatCents(coding.codedCents)}</span> of{' '}
                <span className="num">{formatCents(coding.totalCents)}</span>; the rest is shown as
                “not coded”
              </span>
            ) : null}
          </dd>
        </div>
      </dl>

      {status.sources.length === 0 ? (
        <p id="dates" className="mt-10 text-ink-2">
          No sources are on file yet. Check back after the first data update.
        </p>
      ) : (
        <>
          <nav id="dates" aria-label="Jump to a source" className="mt-8">
            <h2 className="section-title">Dates by source</h2>
            <p className="mt-2 max-w-prose text-sm text-ink-2">
              The latest vote or bill action can be days older than the last check. A campaign
              report can list a period that ends after the check. Choose a topic for details.
            </p>
            <div
              aria-hidden="true"
              className="mt-4 hidden grid-cols-4 gap-4 border-b border-ink py-2 text-sm font-semibold sm:grid"
            >
              <span className="col-span-2">Topic</span>
              <span>Last checked</span>
              <span>Latest date</span>
            </div>
            <ul className="mt-3 divide-y divide-rule border-y border-rule text-sm sm:mt-0 sm:border-t-0">
              {byPeriod.map((source) => (
                <li
                  key={source.id}
                  className="grid grid-cols-2 gap-x-4 pb-3 sm:grid-cols-4 sm:items-center sm:py-0"
                >
                  <a
                    href={`#source-${source.id}`}
                    className="link col-span-2 flex min-h-11 items-center wrap-anywhere font-semibold"
                  >
                    {TOPICS[source.id] ?? source.name}
                  </a>
                  <span className="num">
                    <span className="block text-ink-2 sm:sr-only">Last checked </span>
                    {formatDate(source.freshness.lastSuccessfulCheckAt) ?? 'Not yet checked'}
                  </span>
                  <span className="num">
                    <span className="block text-ink-2 sm:sr-only">Latest date </span>
                    {formatDate(source.freshness.coverageThrough) ?? 'No date'}
                  </span>
                </li>
              ))}
            </ul>
          </nav>
          <ol className="mt-8 space-y-10">
            {status.sources.map((source) => {
              const url = safeHref(source.url);
              const license = safeHref(source.licenseUrl);
              const run = source.lastRun;
              return (
                <li
                  key={source.id}
                  id={`source-${source.id}`}
                  data-source={source.id}
                  data-value={JSON.stringify([
                    run?.status ?? null,
                    run?.id ?? null,
                    source.lastSuccess?.id ?? null,
                    source.lastSuccess?.finishedAt ?? source.lastSuccess?.startedAt ?? null,
                  ])}
                  className="scroll-mt-6"
                >
                  <h2 className="section-title">
                    {url ? (
                      <a className="link-quiet" href={url} rel="noreferrer">
                        {source.name}
                      </a>
                    ) : (
                      source.name
                    )}
                  </h2>
                  <p className="mt-1 max-w-3xl text-ink-2">{source.description}</p>
                  <dl className="mt-4 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-[10rem_1fr]">
                    <dt className="text-ink-2">Terms</dt>
                    <dd>
                      {source.license}{' '}
                      {license ? (
                        <a className="link" href={license} rel="noreferrer">
                          Read the terms
                        </a>
                      ) : null}
                    </dd>
                    <dt className="text-ink-2">Last checked</dt>
                    <dd
                      data-checked
                      data-value={JSON.stringify(source.freshness.lastSuccessfulCheckAt)}
                    >
                      {formatDate(source.freshness.lastSuccessfulCheckAt) ?? 'Not yet checked'}
                      <span className="block text-ink-2">
                        When the source was last fetched successfully, whether or not anything had
                        changed
                      </span>
                    </dd>
                    <dt className="text-ink-2">Last changed</dt>
                    <dd data-changed data-value={JSON.stringify(source.freshness.lastChangedAt)}>
                      {formatDate(source.freshness.lastChangedAt) ?? 'Never'}
                      <span className="block text-ink-2">
                        When new data from this source was last published here
                      </span>
                    </dd>
                    <dt className="text-ink-2">Data covers through</dt>
                    <dd data-covers data-value={JSON.stringify(source.freshness.coverageThrough)}>
                      {formatDate(source.freshness.coverageThrough) ?? 'No date'}
                      {source.freshness.coverageBasis ? (
                        <span className="block text-ink-2">{source.freshness.coverageBasis}</span>
                      ) : null}
                    </dd>
                    <dt className="text-ink-2">Last successful load</dt>
                    <dd>
                      {source.lastSuccess
                        ? `${formatDate(source.lastSuccess.finishedAt ?? source.lastSuccess.startedAt)} (run ${source.lastSuccess.id}, adapter ${source.lastSuccess.adapterVersion}, scope ${source.lastSuccess.scope})`
                        : 'Never'}
                    </dd>
                    <dt className="text-ink-2">Latest run</dt>
                    <dd>
                      {run ? (
                        <>
                          <span className="font-semibold">{STATUS_LABEL[run.status]}</span>, started{' '}
                          {formatDate(run.startedAt)}
                          {run.error ? (
                            <span className="mt-1 block text-ink-2">Error: {run.error}</span>
                          ) : null}
                        </>
                      ) : (
                        'No runs yet'
                      )}
                    </dd>
                    {run && Object.keys(run.counts).length > 0 ? (
                      <>
                        <dt className="text-ink-2">Records loaded</dt>
                        <dd>
                          <ul className="grid grid-cols-2 gap-x-6 gap-y-0.5 sm:grid-cols-3">
                            {runCountRows(run.counts).map((row) => (
                              <li
                                key={row.key}
                                data-count={row.key}
                                data-value={JSON.stringify(run.counts[row.key])}
                                className="flex justify-between gap-3 border-b border-rule py-0.5"
                              >
                                <span className="min-w-0 text-ink-2">{row.label}</span>
                                <span className="num whitespace-nowrap">{row.value}</span>
                              </li>
                            ))}
                          </ul>
                        </dd>
                      </>
                    ) : null}
                  </dl>
                </li>
              );
            })}
          </ol>
        </>
      )}

      <section aria-labelledby="citing" className="rule-strong mt-16 pt-6">
        <h2 id="citing" className="section-title">
          How to cite the underlying sources
        </h2>
        <div className="prose-ledger mt-3 text-ink-2">
          <p>
            Roll-call votes and DW-NOMINATE scores: Lewis, Jeffrey B., Keith Poole, Howard
            Rosenthal, Adam Boche, Aaron Rudkin, and Luke Sonnet.{' '}
            <cite>Voteview: Congressional Roll-Call Votes Database</cite>. https://voteview.com/
          </p>
          <p>
            Campaign finance: Federal Election Commission bulk data,
            https://www.fec.gov/data/browse-data/. Members and identifiers: the public-domain
            congress-legislators project. Bills and policy areas: GovInfo BILLSTATUS and
            Congress.gov.
          </p>
          <p>
            How each figure is computed is on the{' '}
            <Link className="link" href="/methodology">
              methodology
            </Link>{' '}
            page.
          </p>
        </div>
      </section>
    </div>
  );
}
