import { CapabilityError, type CapabilityOutput } from '@civic-ledger/core';
import { X } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { CSSProperties, ReactNode } from 'react';
import { ShareBar } from '@/components/charts/share-bar';
import { MetricCell, metricValue } from '@/components/explore/cell';
import { PartyChip } from '@/components/party-chip';
import { PortraitThumb } from '@/components/portrait-thumb';
import {
  compareHref,
  exploreHref,
  COMPARE_MAX as MAX,
  parseCompareIds as parseIds,
  profileHref,
} from '@/lib/compare-list';
import { allColumns, COLUMN_GROUPS, type ColumnDef } from '@/lib/explore-columns';
import { chamberLabel, formatNumber, formatShare, formerLabel, seatLabel } from '@/lib/format';
import { ENOUGH_VOTES, lowestAgreement, outOfVotes, possessive } from '@/lib/state-finding';
import { STATE_NAMES } from '@/lib/states';
import { congressName } from '@/lib/vote-record';
import { read } from '@/server/capabilities';

export const metadata: Metadata = {
  title: 'Compare',
  description: 'Two to four members of Congress side by side, with how often they voted alike.',
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function ComparePage({ searchParams }: PageProps<'/compare'>) {
  const query = await searchParams;
  const asked = parseIds(first(query.ids));
  const { ids, single, missing, selected } = await resolveSelection(asked);
  const add = first(query.add)?.trim().slice(0, 100) ?? '';

  // "Add a member": one match goes straight in; several become a choice list.
  const matches =
    add && ids.length < MAX ? await read('people.search', { q: add, limit: 8 }) : null;
  // Removing a chosen name from the list cannot turn an ambiguous search
  // into an exact one. Near spellings also require a choice (A122).
  const unique = matches?.total === 1 && !matches.closeMatch ? matches.items[0] : null;
  if (unique && !ids.includes(unique.slug)) {
    redirect(compareHref([...ids, unique.slug]));
  }

  // With nobody chosen the page opens on a real comparison, picked by the home page's rule.
  const pairs = ids.length < 2 ? (await read('states.pairs', {})).items : [];
  const full = pairs.filter((p) => p.senators.length === 2);
  const example = asked.length === 0 ? lowestAgreement(full) : null;
  const shown = example ? example.senators.map((s) => s.slug) : ids;
  const comparison = selected ?? (shown.length >= 2 ? await compare(shown) : null);
  const [{ scorecardColumns: scorecards }, { withData }] = await Promise.all([
    read('explore.table', { limit: 1 }),
    read('explore.facets', { scope: 'all' }),
  ]);
  // A row nobody has a value for compares nothing: it is named under the table instead.
  const people = comparison && 'people' in comparison ? comparison.people : [];
  const [columns, empty] = partition(allColumns(scorecards, withData), (c) =>
    people.some((p) => !['null', '[]'].includes(metricValue(c, p))),
  );
  // Stated once in the Votes heading when everyone's figures share a Congress, else in each cell.
  const congresses = new Set(people.map((p) => p.votesCongress).filter((c) => c !== null));
  const votesCongress = congresses.size === 1 ? ([...congresses][0] ?? null) : null;
  const groupLabel = (group: { id: string; label: string }) =>
    group.id === 'votes' && votesCongress !== null
      ? `${group.label}, ${congressName(votesCongress)}`
      : group.label;

  return (
    <div className="page-frame pt-8 sm:pt-10">
      <header className="max-w-3xl">
        <h1 className="page-title">Compare members</h1>
        <p className="mt-3 text-ink-2">
          How often any two members voted the same way, then their money and records side by side.
          Choose two to four.
        </p>
      </header>

      <form action="/compare" className="mt-8 flex max-w-xl flex-col gap-1.5">
        <label htmlFor="compare-add" className="text-sm font-semibold">
          Add a member{ids.length > 0 ? ` (${ids.length} of ${MAX} chosen)` : ''}
        </label>
        <div className="flex gap-2">
          <input type="hidden" name="ids" value={ids.join(',')} />
          <input
            id="compare-add"
            name="add"
            type="search"
            required
            maxLength={100}
            defaultValue={add}
            disabled={ids.length >= MAX}
            placeholder={ids.length >= MAX ? 'Remove a member to add another' : 'Name'}
            autoComplete="off"
            className="field flex-1"
          />
          <button type="submit" className="btn btn-primary" disabled={ids.length >= MAX}>
            Add
          </button>
        </div>
        {ids.length > 0 && ids.length < MAX ? (
          <p className="text-sm text-ink-2">
            Or{' '}
            <Link href={exploreHref(ids)} className="link">
              pick from the table
            </Link>
            : open any member’s profile and choose “Add to comparison”. Your choices stay in the
            link.
          </p>
        ) : null}
      </form>

      {matches ? <AddMatches typed={add} ids={ids} matches={matches} /> : null}

      {missing.length > 0 ? (
        <NotFound>
          Could not find {NAMES.format(missing)}. Only members on file are counted.
        </NotFound>
      ) : null}
      {ids.length === 1 ? (
        <OneChosen name={single} slug={ids[0]} pairs={full} />
      ) : comparison && 'missing' in comparison ? (
        <NotFound>{comparison.missing}</NotFound>
      ) : comparison ? (
        <>
          <Agreement comparison={comparison} example={example !== null} />
          <ComparePhone
            people={comparison.people}
            ids={shown}
            votesCongress={votesCongress}
            groups={COLUMN_GROUPS.map((group) => ({
              id: group.id,
              label: groupLabel(group),
              rows: columns.filter((c) => c.group === group.id),
            }))}
          />

          <section
            // Four members need about 1140px; until 1280px they keep the stacked layout instead of scrolling sideways.
            className={`relative mt-10 hidden overflow-x-auto bg-paper ${comparison.people.length > 3 ? 'xl:block' : 'lg:block'}`}
            aria-label="Comparison table"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard reachable
            tabIndex={0}
          >
            <table className="w-full min-w-[40rem] border-separate border-spacing-0 text-sm">
              <caption className="sr-only">
                Side-by-side comparison of {comparison.people.map((p) => p.fullName).join(', ')}
              </caption>
              <thead>
                <tr>
                  <td className="sticky left-0 z-[1] w-48 border-b-2 border-ink bg-paper" />
                  {comparison.people.map((p) => (
                    <th
                      key={p.slug}
                      scope="col"
                      className="border-b-2 border-ink px-4 pt-3 pb-4 text-left align-top font-normal"
                    >
                      <PortraitThumb url={p.portraitUrl} size="md" />
                      <Link
                        href={profileHref(p.slug, shown)}
                        className="link-quiet compare-name mt-2 block"
                      >
                        {p.fullName}
                      </Link>
                      <span className="mt-1.5 flex items-center gap-2 text-ink-2">
                        <PartyChip party={p.party} />
                        {chamberLabel(p.chamber)} · {seatLabel(p.chamber, p.state, p.district)}
                      </span>
                      {p.isCurrent ? null : (
                        <span className="mt-1 block text-sm text-ink-3">{formerLabel(p)}</span>
                      )}
                      <Link
                        href={compareHref(shown.filter((id) => id !== p.slug))}
                        className="mt-2 inline-flex min-h-9 items-center gap-1 text-ink-3 hover:text-ink"
                      >
                        <X aria-hidden="true" strokeWidth={1.75} className="size-3.5" />
                        Remove<span className="sr-only"> {p.fullName}</span>
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              {COLUMN_GROUPS.map((group) => {
                const rows = columns.filter((c) => c.group === group.id);
                if (rows.length === 0) return null;
                return (
                  <tbody key={group.id}>
                    <tr>
                      <th
                        scope="colgroup"
                        colSpan={comparison.people.length + 1}
                        className="sticky left-0 border-b border-rule bg-paper px-4 pt-7 pb-2 text-left text-base font-semibold"
                      >
                        {groupLabel(group)}
                      </th>
                    </tr>
                    {rows.map((c) => (
                      <tr key={c.id}>
                        <th
                          scope="row"
                          className="sticky left-0 z-[1] border-b border-rule bg-paper px-4 py-2.5 text-left font-normal text-ink-2"
                        >
                          {c.label}
                          {c.scorecard ? (
                            <span className="block text-xs text-ink-3">
                              Self-described: {c.scorecard.selfDescribedOrientation}
                            </span>
                          ) : null}
                        </th>
                        {comparison.people.map((p) => (
                          <td
                            key={p.slug}
                            className="border-b border-rule px-4 py-2.5 [&>span]:justify-start"
                            data-slug={p.slug}
                            data-column={c.id}
                            data-value={metricValue(c, p)}
                          >
                            <MetricCell column={c} row={p} votesCongress={votesCongress} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                );
              })}
            </table>
          </section>
          {empty.length > 0 ? (
            <p className="mt-4 max-w-prose text-sm text-ink-2" data-empty-columns>
              No data yet for any of them: {empty.map((c) => c.label).join(', ')}.
            </p>
          ) : null}
        </>
      ) : null}

      {ids.length === 0 && full.length > 0 ? (
        <section aria-labelledby="by-state" className="mt-14">
          <h2 id="by-state" className="section-title">
            Compare a state’s two senators
          </h2>
          <ul className="mt-4 flex flex-wrap gap-1.5">
            {full.map((p) => (
              <li key={p.state}>
                <Link
                  href={compareHref(p.senators.map((s) => s.slug))}
                  className="state-tile"
                  title={STATE_NAMES[p.state] ?? p.state}
                >
                  <b>{p.state}</b>
                  <span className="sr-only">
                    {` ${STATE_NAMES[p.state] ?? p.state}: ${p.senators.map((s) => s.fullName).join(' and ')}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function partition<T>(items: readonly T[], keep: (item: T) => boolean): [T[], T[]] {
  return [items.filter(keep), items.filter((item) => !keep(item))];
}

type Comparison = Awaited<ReturnType<typeof read<'people.compare'>>>;
type ComparedPerson = Comparison['people'][number];

/** The answer first: how often they voted alike, as a sentence for two and a list for more. */
function Agreement({ comparison, example }: { comparison: Comparison; example: boolean }) {
  const find = (slug: string) => comparison.people.find((p) => p.slug === slug);
  const name = (slug: string) => find(slug)?.fullName ?? slug;
  const pairs = comparison.voteAgreement;
  const [only] = pairs;
  const value = (p: (typeof pairs)[number]) => JSON.stringify([p.agreed, p.sharedVotes, p.rate]);
  const crossChamber = (p: (typeof pairs)[number]) => find(p.a)?.chamber !== find(p.b)?.chamber;
  const rule =
    'Counts every roll call where both cast a yea or nay, including nominations, amendments and procedure.';

  if (pairs.length === 1 && only) {
    const [a, b] = [find(only.a), find(only.b)];
    const state =
      a?.isCurrent && b?.isCurrent && a.chamber === 'senate' && b.chamber === 'senate'
        ? a.state === b.state
          ? a.state
          : null
        : null;
    return (
      <section
        aria-labelledby="agreement"
        className="mt-10 max-w-3xl border-t-2 border-ink pt-6"
        data-pair={`${only.a},${only.b}`}
        data-value={value(only)}
      >
        {example && state ? (
          <p className="mb-3 text-ink-2">
            One to start with: {possessive(STATE_NAMES[state] ?? state)} senators agree less often
            than any other state’s, among pairs with at least {ENOUGH_VOTES} shared votes.
          </p>
        ) : null}
        <h2 id="agreement" className="finding-title">
          {name(only.a)} and {name(only.b)}{' '}
          {only.sharedVotes === 0 ? (
            crossChamber(only) ? (
              'sit in different chambers, so they never vote on the same roll call.'
            ) : (
              'have not both voted on a roll call yet.'
            )
          ) : (
            <>
              voted the same way on <strong>{outOfVotes(only.agreed, only.sharedVotes)}</strong>.
            </>
          )}
        </h2>
        {only.sharedVotes > 0 ? (
          <p className="mt-3 text-ink-2">
            {only.congress === null ? '' : `${congressName(only.congress)}. `}That is{' '}
            {formatShare(only.rate)}. {rule}
            {state ? (
              <>
                {' '}
                <Link className="link" href={`/state/${state.toLowerCase()}`}>
                  See every vote
                </Link>
              </>
            ) : null}
          </p>
        ) : null}
      </section>
    );
  }
  return (
    <section aria-labelledby="agreement" className="mt-10 max-w-3xl">
      <h2 id="agreement" className="section-title">
        How often they voted alike
      </h2>
      <p className="mt-1.5 text-sm text-ink-2">{rule}</p>
      <ul className="mt-4 divide-y divide-rule border-y border-rule">
        {pairs.map((pair) => (
          <li
            key={`${pair.a}-${pair.b}`}
            className="flex flex-wrap items-center justify-between gap-3 py-3"
            data-pair={`${pair.a},${pair.b}`}
            data-value={value(pair)}
          >
            <span>
              {name(pair.a)} <span className="text-ink-3">and</span> {name(pair.b)}
            </span>
            <span className="flex items-center gap-4 text-sm text-ink-2">
              {pair.sharedVotes === 0 ? (
                crossChamber(pair) ? (
                  'Different chambers, so no shared roll calls'
                ) : (
                  'No shared roll calls'
                )
              ) : (
                <>
                  <span className="num">
                    {formatNumber(pair.agreed)} of {formatNumber(pair.sharedVotes)}
                  </span>
                  {pair.congress === null ? null : <span>{congressName(pair.congress)}</span>}
                  <ShareBar share={pair.rate} />
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Phones: every member stays on screen. Names stick to the top of the window, each metric's
 * label takes a full row, and its values sit beneath in equal columns, so comparing never
 * needs sideways scrolling. Same cells as the table, rendered once for each layout.
 */
function ComparePhone({
  people,
  ids,
  groups,
  votesCongress,
}: {
  people: ComparedPerson[];
  ids: string[];
  votesCongress: number | null;
  groups: { id: string; label: string; rows: ColumnDef[] }[];
}) {
  const columnsStyle = {
    gridTemplateColumns: `repeat(${people.length}, minmax(0, 1fr))`,
  } as CSSProperties;
  return (
    <section
      aria-label="Comparison"
      className={`mt-8 border-b border-rule ${people.length > 3 ? 'xl:hidden' : 'lg:hidden'}`}
    >
      <ul
        className="sticky top-0 z-[2] grid gap-x-2 border-y-2 border-y-ink bg-paper px-0"
        style={columnsStyle}
      >
        {people.map((p) => (
          <li key={p.slug} className="min-w-0">
            <Link
              href={profileHref(p.slug, ids)}
              className="link-quiet flex min-h-11 items-center py-1 text-sm leading-tight font-semibold wrap-anywhere"
            >
              {p.fullName}
            </Link>
          </li>
        ))}
      </ul>
      <div className="grid gap-x-2 border-b border-rule px-0 py-2" style={columnsStyle}>
        {people.map((p) => (
          <div key={p.slug} className="min-w-0 text-xs text-ink-2">
            <PortraitThumb url={p.portraitUrl} size="md" />
            <span className="mt-2 block">
              <PartyChip party={p.party} />
            </span>
            <span className="mt-1 block">
              {chamberLabel(p.chamber)} · {seatLabel(p.chamber, p.state, p.district)}
            </span>
            {p.isCurrent ? null : <span className="mt-1 block text-ink-3">{formerLabel(p)}</span>}
            <Link
              href={compareHref(ids.filter((id) => id !== p.slug))}
              className="flex min-h-11 items-center text-xs wrap-anywhere text-ink-2 hover:text-ink"
            >
              Remove<span className="sr-only"> {p.fullName}</span>
            </Link>
          </div>
        ))}
      </div>
      {groups.map((group) =>
        group.rows.length === 0 ? null : (
          <div key={group.id}>
            <p className="border-b border-rule px-0 pt-6 pb-2 font-semibold">{group.label}</p>
            <dl>
              {group.rows.map((c) => (
                <div
                  key={c.id}
                  className="grid gap-x-2 gap-y-1 border-b border-rule px-0 py-2.5 last:border-b-0"
                  style={columnsStyle}
                >
                  <dt className="col-span-full text-xs text-ink-2">
                    {c.label}
                    {c.scorecard ? (
                      <span className="block text-ink-3">
                        Self-described: {c.scorecard.selfDescribedOrientation}
                      </span>
                    ) : null}
                  </dt>
                  {people.map((p) => (
                    <dd key={p.slug} className="cmp-value min-w-0 text-sm break-words">
                      <span className="sr-only">{p.fullName}: </span>
                      <MetricCell column={c} row={p} votesCongress={votesCongress} />
                    </dd>
                  ))}
                </div>
              ))}
            </dl>
          </div>
        ),
      )}
    </section>
  );
}

type Matches = CapabilityOutput<'people.search'>;
type Pairs = CapabilityOutput<'states.pairs'>['items'];

function OneChosen({ name, slug, pairs }: { name: string | null; slug?: string; pairs: Pairs }) {
  const home = pairs.find((p) => p.senators.some((s) => s.slug === slug));
  const partner = home?.senators.find((s) => s.slug !== slug);
  return (
    <div className="mt-10 border-y border-t-2 border-t-ink border-b-rule py-6">
      <h2 className="subsection-title">Add one more member to compare</h2>
      <p className="mt-2 max-w-prose text-ink-2">
        {name ? `${name} is chosen. ` : ''}Add another name above
        {slug && partner && home ? (
          <>
            , or compare with{' '}
            <Link className="link" href={compareHref([slug, partner.slug])}>
              {partner.fullName}
            </Link>
            , the other senator from {STATE_NAMES[home.state] ?? home.state}
          </>
        ) : null}
        .
      </p>
    </div>
  );
}

const NAMES = new Intl.ListFormat('en-US');

/** What the name typed under "Add a member" found, when that is not one member to add. */
function AddMatches({ typed, ids, matches }: { typed: string; ids: string[]; matches: Matches }) {
  const [chosen, candidates] = partition(matches.items, (m) => ids.includes(m.slug));
  const list = (
    <ul className="mt-2 divide-y divide-rule border-y border-rule">
      {candidates.map((m) => (
        <li key={m.slug}>
          <Link
            href={compareHref([...ids, m.slug])}
            className="flex min-h-11 items-center justify-between gap-3 py-2 hover:text-accent"
          >
            <span className="font-medium">{m.fullName}</span>
            <span className="flex items-center gap-2 text-sm text-ink-2">
              <PartyChip party={m.party} />
              {seatLabel(m.chamber, m.state, m.district)}
              {m.isCurrent ? null : <span className="text-ink-3">{formerLabel(m, 'Former')}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="mt-4 max-w-xl" role="status">
      {chosen.length > 0 ? (
        <p className="text-ink-2">
          {matches.closeMatch && candidates.length === 0 ? `Nobody is named “${typed}”. ` : null}
          {NAMES.format(chosen.map((m) => m.fullName))} {chosen.length === 1 ? 'is' : 'are'} already
          chosen.
        </p>
      ) : null}
      {candidates.length > 0 ? (
        <>
          <p className="text-sm text-ink-2">
            {matches.closeMatch
              ? `Nobody is named “${typed}”. These are the closest:`
              : `Several members match “${typed}”. Choose one:`}
          </p>
          {list}
          {matches.total > matches.items.length ? (
            <p className="mt-2 text-sm text-ink-2">
              Only some of the {formatNumber(matches.total)} matches are listed. Type more of the
              name to narrow them.
            </p>
          ) : null}
        </>
      ) : chosen.length === 0 ? (
        <p className="text-ink-2">
          No member matches “{typed}”. Check the spelling or try a last name.
        </p>
      ) : null}
    </div>
  );
}

function NotFound({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="mt-10 rounded-panel border border-control bg-surface p-6">
      <h2 className="subsection-title">A member in this link was not found</h2>
      <p className="mt-2 text-ink-2">{children}</p>
      <Link href="/compare" className="btn btn-secondary mt-4">
        Start over
      </Link>
    </div>
  );
}

async function resolveSelection(asked: string[]) {
  // The usual comparison needs just one read. When an old link contains
  // missing members, recover the valid ones without parsing an error message.
  const selected = asked.length >= 2 ? await compare(asked) : null;
  if (selected && 'people' in selected) {
    return { ids: asked, single: null, missing: [], selected };
  }
  const names = await Promise.all(asked.map(profileName));
  const ids = asked.filter((_, i) => names[i] !== null);
  const missing = asked.filter((_, i) => names[i] === null);
  return { ids, single: names.find((name) => name !== null) ?? null, missing, selected: null };
}

async function profileName(slug: string): Promise<string | null> {
  try {
    return (await read('people.get', { slug })).person.fullName;
  } catch (error) {
    if (error instanceof CapabilityError && error.code === 'not_found') return null;
    throw error;
  }
}

async function compare(ids: string[]) {
  try {
    return await read('people.compare', { slugs: ids });
  } catch (error) {
    if (error instanceof CapabilityError && error.code === 'not_found') {
      return { missing: error.message };
    }
    throw error;
  }
}
