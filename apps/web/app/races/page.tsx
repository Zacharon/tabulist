import type { CapabilityOutput } from '@civic-ledger/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ResultChart } from '@/components/charts/seat-chart';
import { PartyChip } from '@/components/party-chip';
import { ScrollRegion } from '@/components/scroll-region';
import { SourceList, SourceMark, SourceNotes } from '@/components/sources';
import { DEMO_BUILD } from '@/lib/demo';
import { formatDate, formatNumber, safeHref } from '@/lib/format';
import {
  type HouseResult,
  newcomerLabel,
  newcomerSentence,
  resultGroups,
  resultSentences,
  stateLine,
  stateSentences,
} from '@/lib/house-result';
import { REGISTRATION_NOTICE, raceHref, sortedStates, stateName } from '@/lib/races';
import { STATE_NAMES } from '@/lib/states';
import { read } from '@/server/capabilities';
import { sourceInfos } from '@/server/sources';

export const metadata: Metadata = {
  title: 'Races',
  description:
    'Who won each House seat, and for every House and Senate race the candidates registered with the FEC and the money they reported, each linked to its source.',
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

type RaceList = CapabilityOutput<'races.list'>;
type Item = RaceList['items'][number];

/**
 * Default view: the Senate table and one line per state for the House (the full House list
 * is ~500 rows). A state (`?state=GA`) shows its Senate and House tables in full; so do
 * `?chamber=senate` for the Senate. `?chamber=house` shows the House by state.
 */
export default async function RacesPage({ searchParams }: PageProps<'/races'>) {
  const query = await searchParams;
  const stateParam = first(query.state)?.trim().toUpperCase();
  const state = stateParam && /^[A-Z]{2}$/.test(stateParam) ? stateParam : undefined;
  const chamberParam = first(query.chamber);
  const chamber = chamberParam === 'senate' || chamberParam === 'house' ? chamberParam : undefined;
  const filtered = Boolean(state || chamber);

  const [list, composition, sources] = await Promise.all([
    read('races.list', { state, chamber }),
    read('chamber.composition', {}),
    sourceInfos(),
  ]);
  const result = list.houseResult;
  /** The new Congress has been sworn in, so "today" no longer means the House before it. */
  const begun = composition.asOf >= list.seatsUpOn;
  const senate = list.items.filter((i) => i.seat.chamber === 'senate');
  const house = list.items.filter((i) => i.seat.chamber === 'house');
  const houseByState = Map.groupBy(house, (i) => i.seat.state);
  // Full tables only for one state; everything else gets the compact House-by-state list.
  const fullHouse = state !== undefined;

  const notes = new SourceNotes('races', sources);
  const resultMark = result ? notes.cite(result.provenance) : null;
  notes.cite(list.sources.candidates);
  notes.cite(list.sources.moneyReports);
  notes.cite(list.sources.outsideSpending);
  notes.cite(list.sources.terms);
  const fecDate = formatDate(list.sources.candidates?.retrievedAt ?? null);
  // The states and territories the FEC and congress-legislators use, plus any other code
  // present in the data (the development seed has none of the real ones) or requested.
  const stateOptions = sortedStates([
    ...Object.keys(STATE_NAMES),
    ...list.items.map((i) => i.seat.state),
    ...(state ? [state] : []),
  ]);

  return (
    <div className="page-frame pt-8 sm:pt-10">
      <header
        className={
          result && !filtered
            ? 'grid items-center gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,34rem)]'
            : 'max-w-3xl'
        }
      >
        <div>
          <h1 className="page-title">
            {state
              ? `${list.cycle} races in ${stateName(state)}`
              : chamber === 'senate'
                ? `${list.cycle} Senate races`
                : result
                  ? `Who won the ${list.cycle} House races`
                  : `${list.cycle} races`}
          </h1>
          {result && !state && chamber !== 'senate' ? (
            <ResultText result={result} begun={begun} mark={resultMark} notes={notes} />
          ) : null}
          {!result ? (
            <p className="lede mt-4">
              Every Senate and House seat with a registered candidate or a term that is up. Open a
              seat to see who registered with the FEC and the money each reported.
            </p>
          ) : null}
          {result && state && chamber !== 'senate' && house.length > 0 ? (
            <StateResultText
              state={stateName(state)}
              items={house}
              result={result}
              begun={begun}
              mark={resultMark}
              notes={notes}
            />
          ) : null}
        </div>
        {result && !filtered ? (
          <ResultChart
            groups={resultGroups(result)}
            label={`The House as elected in ${list.cycle}: ${resultGroups(result)
              .map((g) => `${g.count} ${g.label}`)
              .join(', ')}.`}
          />
        ) : null}
      </header>

      <form
        method="get"
        action="/races"
        aria-label="Filter races"
        className="rule-strong mt-8 grid gap-4 pt-6 sm:grid-cols-[minmax(0,16rem)_minmax(0,14rem)_auto] sm:items-end"
      >
        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor="race-state" className="text-sm font-semibold">
            State or territory
          </label>
          <select id="race-state" name="state" className="field w-full" defaultValue={state ?? ''}>
            <option value="">All states</option>
            {stateOptions.map((code) => (
              <option key={code} value={code}>
                {stateName(code)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor="race-chamber" className="text-sm font-semibold">
            Chamber
          </label>
          <select
            id="race-chamber"
            name="chamber"
            className="field w-full"
            defaultValue={chamber ?? ''}
          >
            <option value="">Both chambers</option>
            <option value="senate">Senate</option>
            <option value="house">House</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary">
            Show races
          </button>
          {filtered ? (
            <Link href="/races" className="link text-sm">
              Clear filters
            </Link>
          ) : null}
        </div>
      </form>

      {list.items.length === 0 && list.unplaced.length === 0 ? (
        <p className="mt-10 text-ink-2">
          No races match these filters.{' '}
          <Link href="/races" className="link">
            Show all races
          </Link>
        </p>
      ) : null}

      {chamber !== 'senate' && house.length > 0 ? (
        <section id="house" aria-labelledby="house-title" className="rule-strong mt-12 pt-4">
          <h2 id="house-title" className="section-title">
            House
          </h2>
          <p className="mt-1 text-sm text-ink-2">
            {formatNumber(house.length)} {house.length === 1 ? 'seat' : 'seats'} in{' '}
            {formatNumber(houseByState.size)}{' '}
            {houseByState.size === 1 ? 'state or territory' : 'states and territories'}.{' '}
            {result && !state && house.length > result.votingSeats
              ? `The ${formatNumber(house.length - result.votingSeats)} beyond ${formatNumber(result.votingSeats)} are for D.C. and the territories, whose members do not vote on the floor. `
              : ''}
            {fullHouse
              ? 'An at-large seat is the state’s only House seat.'
              : result
                ? 'Choose a state to see who won each district.'
                : 'Choose a state to see each district.'}
          </p>
          {fullHouse ? (
            <div className="mt-6 space-y-10">
              {sortedStates(houseByState.keys()).map((code) => {
                const items = houseByState.get(code) ?? [];
                return (
                  <div key={code} data-state={code}>
                    <h3 id={`house-${code.toLowerCase()}`} className="subsection-title scroll-mt-6">
                      {stateName(code)}{' '}
                      <span className="num text-base font-normal text-ink-3">
                        {formatNumber(items.length)} {items.length === 1 ? 'seat' : 'seats'}
                      </span>
                    </h3>
                    <SeatTable
                      label={`${list.cycle} House races in ${stateName(code)}`}
                      cycle={list.cycle}
                      items={items}
                      firstColumn="District"
                      won={result ? { begun } : null}
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <>
              {result ? (
                <p className="mt-1 text-sm text-ink-2">
                  “New” counts winners who{' '}
                  {begun ? 'were not in the last House' : 'are not in the House today'}.
                </p>
              ) : null}
              <ul
                className="mt-4 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3"
                aria-label={`${list.cycle} House races by state`}
              >
                {sortedStates(houseByState.keys()).map((code) => {
                  const items = houseByState.get(code) ?? [];
                  const registrations = items.reduce((n, i) => n + i.registrations, 0);
                  const line = stateLine(items);
                  return (
                    <li
                      key={code}
                      data-state-summary={code}
                      data-value={JSON.stringify([items.length, registrations])}
                      className="flex items-baseline justify-between gap-3 border-b border-rule py-2"
                    >
                      <Link href={`/races?state=${code}`} className="link">
                        {stateName(code)}
                      </Link>
                      <span className="num text-sm text-ink-2">
                        {line.seats}
                        {result
                          ? line.added > 0
                            ? `, ${formatNumber(line.added)} new`
                            : ''
                          : `, ${formatNumber(registrations)} registered`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
      ) : null}

      {chamber !== 'house' && senate.length > 0 ? (
        <section id="senate" aria-labelledby="senate-title" className="rule-strong mt-12 pt-4">
          <h2 id="senate-title" className="section-title">
            Senate
          </h2>
          <p className="mt-1 text-sm text-ink-2">
            {formatNumber(senate.length)} {senate.length === 1 ? 'state' : 'states'}. A state with
            no Senate seat up in {list.cycle} appears only if someone registered there.
          </p>
          {result && senate.some((i) => i.seatUp) ? (
            <p className="mt-2 max-w-prose text-ink-2" data-senate-result="none">
              There is no official list of Senate winners on file, so this page cannot say who won.{' '}
              {begun
                ? 'Senators who have been sworn in are on their state’s page.'
                : `Senators elected in ${list.cycle} appear on this site once they are sworn in.`}
            </p>
          ) : null}
          <SeatTable
            label={`${list.cycle} Senate races by state`}
            cycle={list.cycle}
            items={senate}
            firstColumn="State"
            won={null}
          />
        </section>
      ) : null}

      {list.unplaced.length > 0 && state ? (
        <section
          id="unplaced"
          aria-labelledby="unplaced-title"
          className="rule-strong mt-12 pt-4"
          data-unplaced
        >
          <h2 id="unplaced-title" className="section-title">
            Registrations that match no seat
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-ink-2">
            The FEC lists these under a district that does not exist in {stateName(state)}, or with
            no district where there are several. They are shown as filed, not placed in a race.
          </p>
          <ScrollRegion
            label={`Registrations in ${stateName(state)} that match no seat`}
            className="mt-3"
          >
            <table className="w-full text-sm sm:min-w-[40rem]">
              <caption className="sr-only">Registrations that match no seat</caption>
              <thead>
                <tr className="border-b border-ink text-left">
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Filed as
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Candidates
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.unplaced.map((u) => (
                  <tr
                    key={`${u.chamber}|${u.districtAsFiled}`}
                    data-unplaced-group={`${u.chamber}|${u.state}|${u.districtAsFiled ?? ''}`}
                    className="border-b border-rule align-top"
                  >
                    <th scope="row" className="py-3 pr-4 text-left font-normal">
                      {u.chamber === 'senate'
                        ? 'Senate: no Senate seat'
                        : u.districtAsFiled === null
                          ? 'House: district not filed'
                          : `House: district as filed ${u.districtAsFiled} (no such district)`}
                    </th>
                    <td className="py-3 pr-4">
                      <ul className="space-y-1">
                        {u.candidates.map((c) => {
                          const href = DEMO_BUILD ? null : safeHref(c.fecUrl);
                          return (
                            <li
                              key={c.fecCandidateId}
                              className="flex flex-wrap items-center gap-2"
                            >
                              <span>
                                {c.displayName ?? <span className="nodata">Name not filed</span>}
                              </span>
                              <PartyChip party={c.party.name ?? c.party.code} />
                              {href ? (
                                <a href={href} rel="noreferrer" className="link text-xs">
                                  FEC <span className="num">{c.fecCandidateId}</span>
                                </a>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </section>
      ) : null}

      <section aria-labelledby="money-title" className="rule-strong mt-12 max-w-3xl pt-4">
        <h2 id="money-title" className="section-title">
          About the candidate counts
        </h2>
        <p className="mt-3 text-ink-2" data-registration-notice>
          {REGISTRATION_NOTICE}
        </p>
        <p
          className="mt-3 text-ink-2"
          data-races-totals={JSON.stringify([
            list.totals.seats,
            list.totals.registrations,
            list.totals.activeCandidates,
            list.totals.candidatesWithMoneyReports,
            list.totals.candidatesWithoutMoneyReports,
          ])}
        >
          {filtered ? 'These races have' : 'All races together have'}{' '}
          {formatNumber(list.totals.registrations)} FEC registrations for{' '}
          {formatNumber(list.totals.seats)} {list.totals.seats === 1 ? 'seat' : 'seats'}. The FEC
          counts {formatNumber(list.totals.activeCandidates)} as active candidates (status C), and{' '}
          {formatNumber(list.totals.candidatesWithMoneyReports)} have a money report on file.{' '}
          {list.totals.seatsWithoutRegistrations > 0
            ? `${formatNumber(list.totals.seatsWithoutRegistrations)} ${list.totals.seatsWithoutRegistrations === 1 ? 'seat has' : 'seats have'} no registered candidate. `
            : ''}
          {list.totals.unplacedRegistrations > 0
            ? `Another ${formatNumber(list.totals.unplacedRegistrations)} ${list.totals.unplacedRegistrations === 1 ? 'registration matches' : 'registrations match'} no seat; ${state ? 'see above' : 'each state’s page lists its own'}. `
            : ''}
          {fecDate ? `FEC files downloaded ${fecDate}.` : ''}
        </p>
        <p className="mt-3 text-ink-2">
          A seat is listed if its term ends on {formatDate(list.seatsUpOn)}, if an appointee holds
          it until a special election, or if someone registered for it. An appointee listed here may
          already have been replaced.
        </p>
      </section>

      <SourceList notes={notes} title="Sources for this page" />
    </div>
  );
}

function ResultText({
  result,
  begun,
  mark,
  notes,
}: {
  result: HouseResult;
  begun: boolean;
  mark: number | null;
  notes: SourceNotes;
}) {
  const [lead, ...rest] = resultSentences(result);
  return (
    <div
      data-house-result={JSON.stringify([result.winnersListed, result.notInHouseNow])}
      className="mt-5"
    >
      <p className="text-2xl leading-snug font-semibold text-balance sm:text-3xl">
        {lead}
        <SourceMark notes={notes} n={mark} />
      </p>
      <p className="mt-3 text-lg text-ink-2">
        {[...rest, newcomerSentence(result, begun)].join(' ')}
      </p>
      <ClerkLine result={result} begun={begun} />
    </div>
  );
}

function StateResultText({
  state,
  items,
  result,
  begun,
  mark,
  notes,
}: {
  state: string;
  items: Item[];
  result: HouseResult;
  begun: boolean;
  mark: number | null;
  notes: SourceNotes;
}) {
  const [lead, ...rest] = stateSentences(state, items, begun);
  if (!lead) return null;
  return (
    <div className="mt-5" data-state-result>
      <p className="text-2xl leading-snug font-semibold text-balance sm:text-3xl">
        {lead}
        <SourceMark notes={notes} n={mark} />
      </p>
      {rest.length > 0 ? <p className="mt-3 text-lg text-ink-2">{rest.join(' ')}</p> : null}
      <ClerkLine result={result} begun={begun} />
    </div>
  );
}

function ClerkLine({ result, begun }: { result: HouseResult; begun: boolean }) {
  // The demo's winners are invented, so the Clerk is never named as their source.
  if (DEMO_BUILD) return null;
  const clerk = safeHref(result.sourceUrl);
  return (
    <p className="mt-4 text-sm text-ink-3">
      From the{' '}
      {clerk ? (
        <a href={clerk} rel="noreferrer" className="link">
          Clerk of the House’s list of members-elect
        </a>
      ) : (
        'Clerk of the House’s list of members-elect'
      )}
      , dated {formatDate(result.publishedOn)}. The Clerk calls it unofficial
      {begun ? '.' : ' until they are sworn in.'}
    </p>
  );
}

function SeatTable({
  label,
  cycle,
  items,
  firstColumn,
  won,
}: {
  label: string;
  cycle: number;
  items: Item[];
  firstColumn: 'State' | 'District';
  /** Show who won; null = no list of winners for these seats. */
  won: { begun: boolean } | null;
}) {
  return (
    <ScrollRegion label={label} className="mt-3">
      <table className="w-full text-sm sm:min-w-[40rem]">
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr className="border-b border-ink text-left">
            <th scope="col" className="py-2 pr-4 font-semibold">
              {firstColumn}
            </th>
            {won ? (
              <th scope="col" className="py-2 pr-4 font-semibold">
                Won
              </th>
            ) : null}
            <th scope="col" className="py-2 pr-4 font-semibold">
              Member whose term is up
            </th>
            <th scope="col" className="hidden py-2 pr-4 text-right font-semibold sm:table-cell">
              Registered
            </th>
            <th scope="col" className="hidden py-2 pr-4 text-right font-semibold sm:table-cell">
              Active
            </th>
            <th scope="col" className="hidden py-2 text-right font-semibold sm:table-cell">
              With money report
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr
              key={i.seat.key}
              data-seat={i.seat.key}
              data-value={JSON.stringify([
                i.registrations,
                i.activeCandidates,
                i.candidatesWithMoneyReports,
              ])}
              className="rt-row"
            >
              <th scope="row" className="rt-head">
                <Link href={raceHref(cycle, i.seat.key)} className="link text-base">
                  {firstColumn === 'State'
                    ? stateName(i.seat.state)
                    : i.seat.district === 0
                      ? 'At-large'
                      : `District ${i.seat.district}`}
                </Link>
              </th>
              {won ? (
                <td className="rt-cell" data-won={i.winner?.fullName ?? ''}>
                  {i.winner ? (
                    <>
                      <span className="flex flex-wrap items-center gap-2">
                        {i.winner.slug ? (
                          <Link href={`/people/${i.winner.slug}`} className="link font-semibold">
                            {i.winner.fullName}
                          </Link>
                        ) : (
                          <span className="font-semibold">{i.winner.fullName}</span>
                        )}
                        <PartyChip party={i.winner.party} />
                      </span>
                      {i.winner.alreadyInHouse ? null : (
                        <span className="mt-1 block text-ink-3">{newcomerLabel(won.begun)}</span>
                      )}
                    </>
                  ) : (
                    <span className="nodata">No winner on file</span>
                  )}
                </td>
              ) : null}
              <td className="rt-cell">
                {i.incumbents.length > 0 ? (
                  <ul className="space-y-1">
                    {i.incumbents.map((m) => (
                      <li key={m.slug} className="flex flex-wrap items-center gap-2">
                        <Link href={`/people/${m.slug}`} className="link">
                          {m.fullName}
                        </Link>
                        <PartyChip party={m.party} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="nodata">No term up</span>
                )}
                <span className="num mt-1 block text-xs text-ink-2 sm:hidden">
                  {formatNumber(i.registrations)} registered, {formatNumber(i.activeCandidates)}{' '}
                  active
                </span>
              </td>
              <td className="rt-num max-sm:hidden">{formatNumber(i.registrations)}</td>
              <td className="rt-num max-sm:hidden">{formatNumber(i.activeCandidates)}</td>
              <td className="rt-num max-sm:hidden">{formatNumber(i.candidatesWithMoneyReports)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
