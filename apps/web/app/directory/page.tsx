import { directoryPhotoCoverage } from '@civic-ledger/core';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PortraitThumb } from '@/components/portrait-thumb';
import { DEMO_BUILD, STATIC_BUILD } from '@/lib/demo';
import { parseNonNegativeInt, safeHref } from '@/lib/format';
import { STATE_NAMES } from '@/lib/states';
import { readOrInvalid } from '@/server/capabilities';

export const metadata = { title: 'State and local records' };
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
function money(value?: string | null) {
  return value == null ? 'Unavailable' : usd.format(Number(value));
}
const fields = ['q', 'state', 'kind', 'level', 'year', 'sort', 'district', 'place'] as const;
export default async function Directory({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (DEMO_BUILD) notFound();
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const key of fields) {
    const v = params[key];
    if (typeof v === 'string' && v.trim()) {
      query.set(key, key === 'state' ? v.trim().toUpperCase() : v.trim());
    }
  }
  const offset = parseNonNegativeInt(params.offset) ?? 0;
  const result = await readOrInvalid('directory.list', { ...Object.fromEntries(query), offset });
  if (!result.ok)
    return (
      <section className="page-frame py-10">
        <h1 className="page-title">Invalid directory filters</h1>
        <Link href="/directory" className="underline">
          Clear filters
        </Link>
      </section>
    );
  const { total, retrieved } = result.data;
  const states = result.data.states
    .map((code) => ({ code, name: STATE_NAMES[code] ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // With no filter the full list is tens of thousands of mixed records in name order, which
  // helps nobody find a person: the page offers the states and the search instead.
  const browsing = query.size > 0;
  const officials = query.get('kind') === 'Officeholder';
  // Filters beyond the search box and the state stay folded away until one is in use.
  const narrowed = ['level', 'year', 'sort'].some((k) => query.has(k)) || (browsing && !officials);
  const items = browsing ? result.data.items : [];
  const next = browsing ? result.data.next : null;
  const place =
    result.data.items.length > 0 && officials ? STATE_NAMES[query.get('state') ?? ''] : null;
  const everything = (() => {
    const url = new URLSearchParams(query);
    url.delete('kind');
    url.delete('offset');
    return url.size > 0 ? `/directory?${url}` : '/directory?level=State';
  })();
  function page(n: number) {
    const url = new URLSearchParams(query);
    url.set('offset', String(n));
    return `/directory?${url}`;
  }
  return (
    <section className="page-frame records-page py-4 sm:py-8">
      <header className="max-w-3xl">
        <h1 className="page-title">
          {place ? `Who holds office in ${place}` : 'Who holds state and local office'}
        </h1>
        <p className="mt-3 text-ink-2">
          Legislators and statewide officials in all 50 states, plus the mayors, councils, county
          boards and school boards on file.
        </p>
      </header>
      <form
        key={query.toString()}
        action="/directory"
        className="mt-6 max-w-4xl border-t-2 border-ink pt-5"
      >
        {query.has('place') && (
          <label className="mb-3 block text-sm font-semibold">
            Exact jurisdiction{' '}
            <input className="field" name="place" defaultValue={query.get('place') ?? ''} />
          </label>
        )}
        {query.has('district') && (
          <label className="mb-3 block text-sm font-semibold">
            District{' '}
            <input className="field" name="district" defaultValue={query.get('district') ?? ''} />
          </label>
        )}
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
          <label className="text-sm font-semibold">
            Name, place or office
            <input
              type="search"
              name="q"
              maxLength={100}
              defaultValue={query.get('q') ?? ''}
              placeholder="Try King County"
              className="field mt-1 block h-11 w-full bg-surface text-base font-normal"
            />
          </label>
          <Choice name="state" label="State" value={query.get('state')} all="All states">
            {states.map(({ code, name }) => [code, name])}
          </Choice>
          <button type="submit" className="btn btn-primary h-11 px-5">
            Search
          </button>
        </div>
        <details className="group mt-2" open={narrowed}>
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-accent [&::-webkit-details-marker]:hidden">
            Candidates, filings and other filters
            <ChevronDown
              aria-hidden="true"
              strokeWidth={1.75}
              className="size-4 group-open:rotate-180"
            />
          </summary>
          <div className="mt-1 grid grid-cols-2 gap-3 pb-2 lg:grid-cols-4">
            <Choice
              name="kind"
              label="Record"
              // This page is about who holds office, so a first search starts there.
              value={browsing ? query.get('kind') : 'Officeholder'}
              all="All records"
            >
              {['Officeholder', 'Candidate', 'Committee', 'Filing', 'Election', 'Historical'].map(
                (v) => [v, v],
              )}
            </Choice>
            <Choice name="year" label="Year or cycle" value={query.get('year')} all="All years">
              {['2026', '2025', '2024', '2022'].map((v) => [v, v])}
            </Choice>
            <Choice name="level" label="Government" value={query.get('level')} all="All levels">
              {['State', 'County', 'City', 'City and county', 'School board', 'Other'].map((v) => [
                v,
                v,
              ])}
            </Choice>
            <Choice name="sort" label="Order by" value={query.get('sort')} all="Name">
              {[
                ['received', 'Most contributions ($)'],
                ['spent', 'Most expenditures ($)'],
              ]}
            </Choice>
          </div>
          <p className="text-sm text-ink-2">Only reported amounts appear in money rankings.</p>
        </details>
      </form>
      {query.size === 0 ? (
        <section aria-labelledby="by-state" className="mt-8">
          <h2 id="by-state" className="section-title">
            Choose your state
          </h2>
          <ul className="mt-4 grid grid-cols-2 gap-x-6 sm:grid-cols-3 lg:grid-cols-5">
            {states
              .filter(({ code }) => STATE_NAMES[code])
              .map(({ code, name }) => (
                <li key={code} className="border-b border-rule">
                  <Link
                    className="link-quiet flex min-h-11 items-center"
                    href={`/directory?${new URLSearchParams({ state: code, kind: 'Officeholder' })}`}
                  >
                    {name}
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      ) : null}
      {browsing ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b-2 border-ink py-3">
          <strong className="num">
            {items.length ? `${offset + 1}–${offset + items.length} of ` : ''}
            {total.toLocaleString('en-US')} {officials ? 'officeholders' : 'records'}
          </strong>
          <span className="flex flex-wrap gap-x-5 text-sm">
            {officials ? (
              <Link className="link inline-flex min-h-11 items-center" href={everything}>
                Include candidates and filings
              </Link>
            ) : null}
            <Link className="link inline-flex min-h-11 items-center" href="/directory">
              Start over
            </Link>
          </span>
        </div>
      ) : null}
      {browsing && !items.length && (
        <p className="py-10">
          {officials
            ? 'No officeholder on file matches. Local rosters cover only some places, so this does not mean the office is empty.'
            : 'No records on this page. Try fewer filters.'}
        </p>
      )}
      <ul>
        {items.map((r) => (
          <li
            key={r.id}
            className="grid gap-2 border-b border-rule py-4 hover:bg-surface md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)] md:gap-6"
          >
            <div className={r.kind === 'Officeholder' ? 'flex min-w-0 gap-4' : 'min-w-0'}>
              {r.kind === 'Officeholder' ? (
                // No photo on file leaves the space empty, not an empty frame.
                <span className="w-12 shrink-0">
                  {r.photo ? <PortraitThumb url={r.photo.url} size="md" /> : null}
                </span>
              ) : null}
              <div className="min-w-0">
                {officials ? null : (
                  <div className="mb-1 text-sm font-semibold text-accent">
                    {r.kind} {r.year} · {r.state}
                  </div>
                )}
                <h2 className="text-xl leading-tight font-semibold wrap-anywhere">{r.name}</h2>
                <RecordSourceLink url={r.url} label={recordSourceLabel(r)} />
                {r.photo ? <PhotoCredit photo={r.photo} /> : null}
              </div>
            </div>
            <div className={r.kind === 'Officeholder' ? 'pl-16 md:pl-0' : undefined}>
              <div className="font-medium">{r.office}</div>
              <p className="text-sm text-ink-2">
                {r.level}
                {officials && !query.has('state') ? ` · ${STATE_NAMES[r.state] ?? r.state}` : null}
                {r.place !== r.state && (
                  <>
                    {' '}
                    ·{' '}
                    <Link
                      className="link"
                      href={`/directory?${new URLSearchParams({ state: r.state, place: r.place })}`}
                    >
                      {r.place}
                    </Link>
                  </>
                )}
              </p>
              {r.status && <p className="mt-1 text-sm text-ink-2">{r.status}</p>}
            </div>
            {r.kind === 'Election' || r.kind === 'Historical' ? (
              <p className="text-sm">
                {r.kind === 'Historical' ? 'Historical cycle' : 'Election listing'} · {r.year}
              </p>
            ) : r.kind === 'Filing' ? (
              <div className="text-sm wrap-anywhere">
                {r.publisherId && <>Source ID · {r.publisherId}</>}
                {r.state === 'CO' && (
                  <p>
                    <Link
                      className="link"
                      href={`/payments?source=CO&q=${encodeURIComponent(r.publisherId ?? '')}`}
                    >
                      Search October and November expenditures
                    </Link>
                  </p>
                )}
              </div>
            ) : r.kind === 'Officeholder' ? (
              r.term ? (
                <p className="pl-16 text-sm text-ink-2 md:pl-0">Listed term ends {r.term}</p>
              ) : null
            ) : (
              <dl className="text-sm">
                {[
                  ['Contributions', r.received],
                  ['Expenditures', r.spent],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="flex flex-wrap justify-between gap-2 border-b border-rule py-1"
                  >
                    <dt>{label}</dt>
                    <dd className="num font-semibold">{money(value)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
      </ul>
      <nav aria-label="Results" className="flex justify-between py-6">
        {offset > 0 && (
          <Link className="btn" href={page(Math.max(offset - 25, 0))}>
            Previous
          </Link>
        )}
        {next !== null && (
          <Link className="btn btn-primary ml-auto" href={page(next)}>
            Next 25 →
          </Link>
        )}
      </nav>
      <section aria-labelledby="about-records" className="mt-10 border-t border-rule pt-6">
        <h2 id="about-records" className="subsection-title mb-3">
          About these records
        </h2>
        <div className="max-w-3xl space-y-3 text-sm text-ink-2">
          <p>
            {total.toLocaleString('en-US')} {browsing ? 'matching records' : 'records on file'},
            last gathered {retrieved}: all 50 state rosters, and selected mayors, councils, county
            boards and school boards. Washington filings cover 2025 and 2026. A missing place has no
            confirmed coverage here.
          </p>
          <p>
            <Link className="link" href={kindHref('Election', query.get('state'))}>
              State candidates
            </Link>{' '}
            · 2026 except New Jersey (2025). A listing does not establish victory or campaign
            income.
          </p>
          <p>
            Names and contests adapted from{' '}
            <a className="link" href="https://www.callthemap.com/results">
              Call the Map
            </a>{' '}
            (
            <a className="link" href="https://creativecommons.org/licenses/by/4.0/">
              CC BY 4.0
            </a>
            ) and{' '}
            <a className="link" href="https://civicapi.org">
              civicAPI
            </a>
            , with official lists from Vermont and New Jersey.
          </p>
          <p>
            <Link className="link" href={kindHref('Historical', query.get('state'))}>
              Historical legislative candidates
            </Link>{' '}
            · 2022 or 2024 cycle from Adam Bonica’s{' '}
            <a className="link" href="https://data.stanford.edu/dime">
              DIME 4.0, Stanford University Libraries
            </a>
            .
          </p>
          {query.has('state') && (
            <Link className="link" href={`/committees?state=${query.get('state')}`}>
              Federal committees with a {query.get('state')} mailing address
            </Link>
          )}
        </div>
        {result.data.filingPortals.length > 0 && (
          <details className="border-b border-rule py-4 text-sm" open={query.has('state')}>
            <summary className="font-semibold cursor-pointer text-accent">
              Campaign records by state ({result.data.filingPortals.length})
            </summary>
            <p className="mt-2 max-w-3xl">
              State websites link to original reports. Indexed records come from the sources linked
              in each row. Arizona, Oregon and Wisconsin cover selected cities. Michigan, North
              Carolina and Ohio show candidate or ballot listings, with Ohio limited to Franklin
              County. Idaho entries are spending chart labels and may include surnames alone.
            </p>
            <ul className="grid gap-3 mt-4 md:grid-cols-2">
              {result.data.filingPortals.map((p) => (
                <li key={p.state}>
                  <a href={p.url} className="link">
                    {p.state} · {p.publisher} ↗
                  </a>
                  {result.data.filingCounts[p.state] ? (
                    <p>
                      <Link className="link" href={`/directory?kind=Filing&state=${p.state}`}>
                        Browse {result.data.filingCounts[p.state]?.toLocaleString('en-US')} indexed
                        records
                      </Link>
                    </p>
                  ) : (
                    <p className="text-ink-2 text-xs">
                      {p.checked} ·{' '}
                      {p.evidence === 'search index'
                        ? 'Found via search. Direct access unconfirmed.'
                        : p.evidence === 'application shell'
                          ? 'Requires JavaScript'
                          : 'Publisher page checked'}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
        <details className="border-b border-rule py-3 text-sm text-ink-2">
          <summary className="cursor-pointer font-semibold">What counts as a record?</summary>
          <p className="mt-2 max-w-3xl">
            Filing indexes show publisher records, which may include historical registrations.
            Filing year filters apply only to dated filings. Rosters may lag office changes. A
            filing can include a withdrawn candidate and does not establish who won. Contributions
            and expenditures are reported by campaigns or committees, not personal income.
            Unavailable means a report or amount is missing.
          </p>
          <p className="mt-2 max-w-3xl">
            A combined government, such as Denver or San Francisco, appears once and matches both
            city and county filters. Other includes special districts and filings without a clear
            level. Filing year excludes officeholders.
          </p>
          {STATIC_BUILD ? (
            <p className="mt-2 max-w-3xl">This static copy leaves out state officeholder photos.</p>
          ) : DEMO_BUILD ? null : (
            <PhotoCoverage />
          )}
        </details>
      </section>
    </section>
  );
}

function Choice({
  name,
  label,
  value,
  all,
  children,
}: {
  name: string;
  label: string;
  value: string | null;
  all: string;
  children: readonly (readonly string[])[];
}) {
  return (
    <label className="min-w-0 text-sm font-semibold">
      {label}
      <select
        name={name}
        defaultValue={value ?? ''}
        className="field mt-1 block h-11 w-full bg-surface px-1 text-base font-normal"
      >
        <option value="">{all}</option>
        {children.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Photos follow what Wikipedia has, so how many officeholders have one is stated, not implied. */
function PhotoCoverage() {
  const { photos, linked } = directoryPhotoCoverage();
  return (
    <p className="mt-2 max-w-3xl" data-photo-coverage>
      Photos: {photos.toLocaleString('en-US')} of the {linked.toLocaleString('en-US')} state
      officeholders whose Open States record links a Wikipedia article have a freely licensed lead
      photo there. A blank frame means none was found, not that anything is wrong with the record.
      Candidates and filings never show photos.
    </p>
  );
}

function kindHref(kind: string, state: string | null) {
  const params = new URLSearchParams({ kind });
  if (state) params.set('state', state);
  return `/directory?${params}`;
}

function recordSourceLabel(r: {
  source: string;
  id: string;
  kind: string;
  url: string;
  retrieved?: string;
}) {
  if (r.source === 'pdc') return `WA disclosure · ${r.id}`;
  if (r.source === 'king') return 'King County Council';
  if (r.kind === 'Historical' || r.kind === 'Election') return `Candidate source · ${r.retrieved}`;
  if (r.kind === 'Filing') {
    const label = /\.(zip|xlsx|txt|csv)$/i.test(r.url) ? 'Download source file' : 'Publisher';
    return `${label} · ${r.retrieved}`;
  }
  return r.retrieved ? `Official roster · ${r.retrieved}` : 'Open States';
}

function RecordSourceLink({ url, label }: { url: string; label: string }) {
  const href = safeHref(url);
  if (!href) return <span className="mt-1 inline-block text-sm text-ink-2">{label}</span>;
  return (
    <a href={href} className="mt-1 inline-block text-sm text-ink-2 underline underline-offset-4">
      {label} ↗
    </a>
  );
}

function PhotoCredit({
  photo,
}: {
  photo: { credit: string | null; licence: string; licenceUrl: string | null; file: string };
}) {
  const licenceHref = safeHref(photo.licenceUrl);
  const fileHref = safeHref(photo.file);
  return (
    <p className="mt-1 text-xs text-ink-3" data-photo-credit>
      Photo: {photo.credit ?? 'author not stated'} ·{' '}
      {licenceHref ? (
        <a className="underline underline-offset-2" href={licenceHref}>
          {photo.licence}
        </a>
      ) : (
        photo.licence
      )}{' '}
      ·{' '}
      {fileHref ? (
        <a className="underline underline-offset-2" href={fileHref}>
          file page
        </a>
      ) : (
        'file page'
      )}{' '}
      via Wikipedia
    </p>
  );
}
