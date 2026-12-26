import type { CapabilityOutput } from '@civic-ledger/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PartyChip } from '@/components/party-chip';
import { SearchBox } from '@/components/site-search';
import { type SourceInfo, SourceList, SourceMark, SourceNotes } from '@/components/sources';
import { billPath, votePath } from '@/lib/congress';
import { isHomeAddress, readQuestion } from '@/lib/finder/lookup';
import { districtId, placeName } from '@/lib/finder/places';
import { searchPlaces } from '@/lib/finder/search-places';
import { anywayHref } from '@/lib/finder/site-search';
import {
  formatDate,
  formatNumber,
  formerLabel,
  memberTitle,
  safeHref,
  shortTitle,
} from '@/lib/format';
import { read } from '@/server/capabilities';
import { sourceInfos } from '@/server/sources';

export const metadata: Metadata = {
  title: 'Search',
  description: 'Find a member of Congress, a state, a district, or a bill that came to a vote.',
};

type People = CapabilityOutput<'people.search'>;
type Measures = CapabilityOutput<'votes.search'>;

const PEOPLE = 20;
const MEASURES = 10;
const EXAMPLES = ['Bernie Sanders', 'AOC', 'Texas', 'TX-10', 'Farm bill', 'HR 1'];

const first = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value)?.trim().slice(0, 100) ?? '';

/** Members in office, unless only someone from the past fits the name as typed. */
async function findPeople(q: string, everyone: boolean): Promise<People> {
  if (!everyone) {
    const current = await read('people.search', { q, scope: 'current', limit: PEOPLE });
    if (current.total > 0 && !current.closeMatch) return current;
  }
  return read('people.search', { q, limit: PEOPLE });
}

/** What to look up. A home address belongs in the other box, unless the visitor says it is none. */
function readSearch(query: Awaited<PageProps<'/search'>['searchParams']>) {
  const q = first(query.q);
  const question = readQuestion(q);
  const located = question.kind === 'zip' || isHomeAddress(question);
  return {
    q,
    everyone: first(query.scope) === 'all',
    lookUp: q !== '' && (!located || first(query.anyway) === '1'),
    href: located ? anywayHref(q) : `/search?q=${encodeURIComponent(q)}`,
    why: question.kind === 'help' ? question.text : null,
  };
}

export default async function SearchPage({ searchParams }: PageProps<'/search'>) {
  const { q, everyone, lookUp, href, why } = readSearch(await searchParams);
  const [people, measures, sources] = lookUp
    ? await Promise.all([
        findPeople(q, everyone),
        read('votes.search', { q, limit: MEASURES }),
        sourceInfos(),
      ])
    : [null, null, []];
  const places = lookUp ? searchPlaces(q) : [];
  const nothing = lookUp && !places.length && !people?.total && !measures?.total;

  return (
    <div className="page-frame search-page pt-8 sm:pt-10">
      <h1 className="page-title">Search</h1>
      <SearchBox q={q} key={q} />
      {lookUp && !nothing ? null : <SearchHelp q={q} nothing={nothing} why={why} />}

      {places.length > 0 ? (
        <Results id="places" title="Places">
          {places.map((place) => (
            <li key={place.href} className="border-b border-rule">
              <Link href={place.href} className="link flex min-h-11 items-center py-2 text-lg">
                {place.label}
              </Link>
            </li>
          ))}
        </Results>
      ) : null}
      {people && people.total > 0 ? <PeopleFound people={people} q={q} href={href} /> : null}
      {measures && measures.total > 0 ? (
        <MeasuresFound measures={measures} sources={sources} />
      ) : null}
    </div>
  );
}

/** Shown before a search, after one that found nothing, and for a home address. */
function SearchHelp({ q, nothing, why }: { q: string; nothing: boolean; why: string | null }) {
  return (
    <div className="mt-6 max-w-prose text-ink-2" role={nothing ? 'status' : undefined}>
      {nothing ? (
        <p>
          Nothing here fits “{q}”. Try a last name, one word from a bill’s title, or a bill number.
          Bills are listed only once the House or Senate has voted on them.
        </p>
      ) : q ? (
        <p>
          {why ? `${why} Use` : 'To find your members by address or ZIP code, use'}{' '}
          <Link className="link" href="/">
            the box on the home page
          </Link>
          . It keeps where you live off this site.{' '}
          <Link className="link" href={anywayHref(q)} prefetch={false}>
            Not an address? Search for it
          </Link>
        </p>
      ) : null}
      <p className="mt-3">
        For example:{' '}
        {EXAMPLES.map((example, i) => (
          <span key={example}>
            {i > 0 ? ', ' : ''}
            <Link className="link" href={`/search?q=${encodeURIComponent(example)}`}>
              {example}
            </Link>
          </span>
        ))}
      </p>
    </div>
  );
}

function Results({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="mt-10 max-w-3xl">
      <h2 id={id} className="section-title">
        {title}
      </h2>
      {note ? <p className="mt-1.5 text-ink-2">{note}</p> : null}
      <ul className="mt-3 border-t border-ink">{children}</ul>
    </section>
  );
}

const more = (shown: number, total: number) =>
  total > shown ? `The first ${formatNumber(shown)} of ${formatNumber(total)}.` : null;

function PeopleFound({ people, q, href }: { people: People; q: string; href: string }) {
  const onlyCurrent = people.items.every((p) => p.isCurrent);
  return (
    <>
      <Results
        id="members"
        title={people.closeMatch ? 'Members with a similar name' : 'Members of Congress'}
        note={
          people.closeMatch
            ? `Nobody is named “${q}”. These are the closest.`
            : more(people.items.length, people.total)
        }
      >
        {people.items.map((p) => (
          <li
            key={p.slug}
            data-found={p.slug}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule py-2.5"
          >
            <Link
              href={`/people/${p.slug}`}
              className="link inline-flex min-h-9 items-center text-lg"
            >
              {p.fullName}
            </Link>
            <PartyChip party={p.party} />
            <span className="text-sm text-ink-2">
              {formerLabel(p) ?? memberTitle(p.chamber)}
              {p.state
                ? `, ${placeName(districtId(p.state, p.chamber === 'house' ? (p.district ?? 0) : 0))}`
                : ''}
            </span>
          </li>
        ))}
      </Results>
      {onlyCurrent && !people.closeMatch ? (
        <p className="mt-3 text-sm">
          <Link className="link inline-flex min-h-9 items-center" href={`${href}&scope=all`}>
            Search former members too
          </Link>
        </p>
      ) : null}
    </>
  );
}

function MeasuresFound({
  measures,
  sources,
}: {
  measures: Measures;
  sources: readonly SourceInfo[];
}) {
  const notes = new SourceNotes('measures', sources);
  return (
    <>
      <Results
        id="measures"
        title="Bills, resolutions and nominees"
        note={[
          more(measures.items.length, measures.total),
          'Bills and resolutions first, then nominees, by latest vote.',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {measures.items.map((m) => (
          // Two bills of one Congress can share a title; two cannot share their latest roll call.
          <Measure
            key={`${m.latest.rollcall.chamber} ${m.congress} ${m.latest.rollcall.number}`}
            measure={m}
            notes={notes}
          />
        ))}
      </Results>
      <SourceList notes={notes} />
    </>
  );
}

function Measure({
  measure: m,
  notes,
}: {
  measure: Measures['items'][number];
  notes: SourceNotes;
}) {
  const { rollcall, sourceTally, officialUrl } = m.latest;
  // The everyday title says more than "To provide for reconciliation…".
  const [everyday] = m.otherTitles;
  const billHref = safeHref(m.bill?.url);
  const voteHref = safeHref(officialUrl);
  const title = shortTitle(m.title).text;
  const vote = `${rollcall.result}, ${formatNumber(sourceTally.yea)} to ${formatNumber(sourceTally.nay)}`;
  return (
    <li className="border-b border-rule py-3" data-measure={m.title}>
      <p className="font-medium">
        {billHref ? (
          <a className="link" href={billHref} rel="noreferrer">
            {title}
          </a>
        ) : (
          title
        )}
      </p>
      {everyday ? <p className="mt-0.5 text-ink-2">Also: {shortTitle(everyday).text}</p> : null}
      <p className="mt-1 text-sm text-ink-2">
        {m.bill ? `${m.bill.billType.toUpperCase()} ${m.bill.number}. ` : ''}
        Latest vote: {rollcall.question}, {formatDate(rollcall.voteDate)}.{' '}
        {voteHref ? (
          <a className="link" href={voteHref} rel="noreferrer">
            {vote}
          </a>
        ) : (
          vote
        )}
        <SourceMark notes={notes} n={notes.cite(rollcall.provenance)} />{' '}
        <a className="link" href={votePath(rollcall)}>
          See how members voted
        </a>
        {m.bill && (
          <>
            {' '}
            ·{' '}
            <a className="link" href={billPath(m.bill)}>
              Bill record
            </a>
          </>
        )}
        {m.rollcalls > 1 ? ` ${formatNumber(m.rollcalls)} roll calls in all.` : ''}
      </p>
    </li>
  );
}
