import type { CapabilityOutput } from '@civic-ledger/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Boundary } from '@/components/boundary';
import { CareerTimeline } from '@/components/charts/career-timeline';
import { ContactDetails } from '@/components/contact-details';
import { JsonLd } from '@/components/json-ld';
import { MemberPortrait } from '@/components/member-portrait';
import { PartyChip } from '@/components/party-chip';
import { MemberDistrictMap } from '@/components/profile/member-district-map';
import { MoneySection } from '@/components/profile/money-section';
import { LatestVotes, PartyFinding } from '@/components/profile/party-finding';
import { PlatformSection } from '@/components/profile/platform-section';
import { PromisesSection } from '@/components/profile/promises-section';
import { ScoresSection } from '@/components/profile/scores-section';
import { ProfileSection, SectionFallback } from '@/components/profile/section';
import { VotesSection } from '@/components/profile/votes-section';
import { SourceList, SourceMark, SourceNotes } from '@/components/sources';
import { COMPARE_MAX, compareHref, exploreHref, parseCompareIds } from '@/lib/compare-list';
import { DEMO_BUILD } from '@/lib/demo';
import { districtId, placeName } from '@/lib/finder/places';
import {
  formatCents,
  formatDate,
  formatShare,
  formatYears,
  memberTitle,
  parsePositiveInt,
  safeHref,
  serviceYears,
} from '@/lib/format';
import { raceHref, raceTitle } from '@/lib/races';
import { SITE_URL } from '@/lib/site';
import { outOfVotes, lastName as surname } from '@/lib/state-finding';
import { cardFigures, congressName, missedFact } from '@/lib/vote-record';
import { apiLogger } from '@/server/api/runtime';
import { read, readOrNotFound } from '@/server/capabilities';
import { comparedNames } from '@/server/compare-names';
import { sourceInfos } from '@/server/sources';
import { stateRecord } from '@/server/state-record';

const IDENTIFIER_LINKS: Record<string, { label: string; href: (id: string) => string | null }> = {
  bioguide: {
    label: 'Congressional Biographical Directory',
    href: (id) => `https://bioguide.congress.gov/search/bio/${encodeURIComponent(id)}`,
  },
  fec_candidate: {
    label: 'FEC candidate record',
    href: (id) => `https://www.fec.gov/data/candidate/${encodeURIComponent(id)}/`,
  },
  govtrack: {
    label: 'GovTrack member page',
    href: (id) =>
      /^\d+$/.test(id)
        ? `https://www.govtrack.us/congress/members/${encodeURIComponent(id)}`
        : null,
  },
  icpsr: {
    label: 'Voteview member page',
    href: (id) => `https://voteview.com/person/${encodeURIComponent(id)}`,
  },
  opensecrets: {
    label: 'OpenSecrets profile',
    href: (id) =>
      /^N\d{8}$/.test(id)
        ? `https://www.opensecrets.org/members-of-congress/summary?cid=${encodeURIComponent(id)}`
        : null,
  },
  wikidata: {
    label: 'Wikidata item',
    href: (id) =>
      /^Q\d+$/.test(id) ? `https://www.wikidata.org/wiki/${encodeURIComponent(id)}` : null,
  },
};

const SECTIONS = [
  { id: 'votes', label: 'Votes' },
  { id: 'money', label: 'Money' },
  { id: 'promises', label: 'Promises' },
  { id: 'platform', label: 'Platform and record' },
  { id: 'career', label: 'Career' },
  { id: 'scores', label: 'Scores' },
  { id: 'records', label: 'Source records' },
] as const;

/** The same person on their own site and in public registers. */
function sameAs(
  identifiers: { scheme: string; value: string }[],
  website: string | null | undefined,
): string[] {
  const id = (scheme: string) => identifiers.find((i) => i.scheme === scheme)?.value;
  const [bioguide, wikidata] = [id('bioguide'), id('wikidata')];
  return [
    website,
    bioguide && `https://bioguide.congress.gov/search/bio/${encodeURIComponent(bioguide)}`,
    wikidata &&
      /^Q\d+$/.test(wikidata) &&
      `https://www.wikidata.org/wiki/${encodeURIComponent(wikidata)}`,
  ].filter((url): url is string => Boolean(url));
}

/** The top of this page as schema.org facts. */
function memberFacts(profile: CapabilityOutput<'people.get'>, slug: string) {
  const { person, card, portrait, identifiers, contact } = profile;
  const title = memberTitle(card.chamber);
  return {
    '@type': 'ProfilePage',
    mainEntity: {
      '@type': 'Person',
      name: person.fullName,
      url: `${SITE_URL}/people/${slug}`,
      ...(portrait ? { image: SITE_URL + portrait.url } : {}),
      ...(card.isCurrent && title ? { jobTitle: title } : {}),
      ...(card.isCurrent && card.chamber
        ? {
            memberOf: {
              '@type': 'GovernmentOrganization',
              name:
                card.chamber === 'senate'
                  ? 'United States Senate'
                  : 'United States House of Representatives',
            },
          }
        : {}),
      sameAs: sameAs(identifiers, contact?.website),
    },
  };
}

const firstParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export async function generateMetadata({ params }: PageProps<'/people/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  const profile = await readOrNotFound('people.get', { slug: safeSlug(slug) });
  const { person, card } = profile;
  const role = memberTitle(card.chamber);
  const state = card.state ? placeName(card.state.toLowerCase()) : null;
  const seat = role && state ? `${card.isCurrent ? '' : 'former '}${role} for ${state}` : null;
  return {
    // Search results cut a title near 60 characters, so the name comes first.
    title:
      card.isCurrent && role ? `${person.fullName}, ${role}: votes and money` : person.fullName,
    description: `${person.fullName}${seat ? `, ${seat}` : ''}: every roll-call vote on file, where the campaign money comes from${profile.contact ? ' and how to reach the office' : ''}. Each figure links to its source.`,
  };
}

function safeSlug(slug: string) {
  // Invalid slugs fail capability validation; map them to a slug that cannot exist → 404.
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length <= 120 ? slug : 'not-found';
}

export default async function PersonPage({ params, searchParams }: PageProps<'/people/[slug]'>) {
  const { slug: rawSlug } = await params;
  const query = await searchParams;
  const slug = safeSlug(rawSlug);
  const chosen = parseCompareIds(firstParam(query.compare));
  const [profile, record, sources, compared, promises, { curated }, races] = await Promise.all([
    readOrNotFound('people.get', { slug }),
    readOrNotFound('votes.record', { slug }),
    sourceInfos(),
    comparedNames(chosen),
    readOrNotFound('promises.list', { slug }),
    read('explore.facets', {}),
    // The member's election-cycle races (registered there, or sitting there with the seat up).
    read('races.list', { person: slug }).catch((error: unknown) => {
      // The race link is extra: fail soft, but never silently.
      apiLogger().warn(
        { err: error, capability: 'races.list' },
        'races.list unavailable on a profile',
      );
      return null;
    }),
  ]);
  // Comparison in progress (carried from Compare through Explore): add to it, don't restart.
  const others = compared.filter((m) => m.slug !== slug);
  const inComparison = compared.some((m) => m.slug === slug);
  const ids = compared.map((m) => m.slug);
  const compareAction =
    compared.length === 0
      ? { href: compareHref([slug]), label: 'Compare with others' }
      : inComparison
        ? { href: compareHref(ids), label: 'Back to comparison' }
        : ids.length >= COMPARE_MAX
          ? { href: compareHref(ids), label: `Comparison full (${COMPARE_MAX} of ${COMPARE_MAX})` }
          : {
              href: compareHref([...ids, slug]),
              label: `Add to comparison (${ids.length + 1} of ${COMPARE_MAX})`,
            };
  const { person, card, terms, candidacies, identifiers, platform } = profile;
  // Nothing curated in either: one line, not two empty sections. For nobody at all: no line.
  const saidNothing = promises.summary.total === 0 && platform.length === 0;
  const tracked = curated.promises + curated.platformPositions > 0;
  const sections = SECTIONS.filter(
    (s) => !(s.id === 'platform' && saidNothing) && !(s.id === 'promises' && !tracked),
  );
  const cycle = parsePositiveInt(query.cycle);
  const votesPage = parsePositiveInt(query.vpage) ?? 1;
  const area = firstParam(query.area) ?? null;
  const congress = parsePositiveInt(query.congress);

  const headerNotes = new SourceNotes('summary', sources);
  const personMark = headerNotes.cite(person.provenance);
  const termMark = headerNotes.cite(terms[0]?.provenance);
  const portraitMark = headerNotes.cite(profile.portrait?.provenance);
  const title = memberTitle(card.chamber);
  const name = surname(card.sortName);
  // Everyone who represents the same place: the state, or the House member's own district.
  const place =
    card.isCurrent && card.state
      ? card.chamber === 'house' && card.district
        ? districtId(card.state.toLowerCase(), card.district)
        : card.state.toLowerCase()
      : null;
  const shared =
    card.isCurrent && card.chamber === 'senate' && card.state
      ? (await stateRecord(card.state)).shared
      : null;
  const colleague = shared && (shared.a.slug === slug ? shared.b : shared.a);
  const missed = missedFact(cardFigures(card), {
    isCurrent: card.isCurrent,
    seated: record.seated,
  });
  const seatName = card.state
    ? placeName(
        card.chamber === 'house' && card.district
          ? districtId(card.state.toLowerCase(), card.district)
          : card.state.toLowerCase(),
      )
    : null;
  const careerNotes = new SourceNotes('career', sources);
  careerNotes.citeAll([...terms.map((t) => t.provenance), ...candidacies.map((c) => c.provenance)]);

  return (
    <div className="page-frame pt-6 sm:pt-8">
      {DEMO_BUILD ? null : <JsonLd data={memberFacts(profile, slug)} />}
      <header className="profile-header min-w-0">
        <nav aria-label="Breadcrumb" className="text-sm text-ink-2">
          <Link href={exploreHref(ids)} className="link">
            All members
          </Link>{' '}
          <span aria-hidden="true" className="px-1 text-ink-3">
            /
          </span>{' '}
          <span aria-current="page">{person.fullName}</span>
        </nav>
        <h1 className="page-title mt-4">
          {person.fullName}
          <SourceMark notes={headerNotes} n={personMark} />
        </h1>
        {/* After the h1 in the DOM so assistive tech reads the name first; CSS grid puts it at left. */}
        <MemberPortrait
          portrait={profile.portrait}
          name={person.fullName}
          notes={headerNotes}
          mark={portraitMark}
        />
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-lg">
          <PartyChip party={card.party} full />
          <span>
            {card.isCurrent ? '' : 'Former member. Last served as '}
            {title && seatName ? `${title} for ${seatName}` : (seatName ?? 'Seat unknown')}
            <SourceMark notes={headerNotes} n={termMark} />
          </span>
        </p>
        <p className="mt-1 text-ink-2">
          {card.isCurrent
            ? card.serviceStart && `In Congress since ${card.serviceStart.slice(0, 4)}. `
            : card.serviceStart &&
              `Served ${serviceYears(card)}${card.tenureYears !== null ? ` (${formatYears(card.tenureYears)} in Congress)` : ''}; last term ended ${formatDate(card.termEnd) ?? 'on an unknown date'}.`}
          {place ? (
            <Link
              href={place.includes('-') ? `/district/${place}` : `/state/${place}`}
              className="link"
            >
              Everyone who represents {placeName(place)}
            </Link>
          ) : null}
        </p>
        {profile.contact ? (
          <div className="mt-3">
            <ContactDetails contact={profile.contact} name={person.fullName} full />
            <p className="mt-1 text-sm text-ink-2">
              This is the member’s own office in Washington. Offices mostly answer the people they
              represent, so say{' '}
              {card.chamber === 'senate' ? 'which town you live in' : 'your ZIP code'}.
              <SourceMark notes={headerNotes} n={termMark} />
            </p>
          </div>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-2">
          <Link
            href={compareAction.href}
            className="btn btn-secondary max-w-full px-2.5 text-center whitespace-normal min-[360px]:px-4"
            data-compare-action
          >
            {compareAction.label}
          </Link>
          {races && races.items.length > 0 ? (
            <p className="w-full text-sm text-ink-2" data-race-links>
              {races.cycle} {races.items.length === 1 ? 'race' : 'races'}:{' '}
              {races.items.map((r, i) => (
                <span key={r.seat.key}>
                  {i > 0 ? ', ' : ''}
                  <Link href={raceHref(races.cycle, r.seat.key)} className="link">
                    {raceTitle(r.seat)}
                  </Link>
                </span>
              ))}
              . <span className="text-ink-3">FEC registration is not a ballot listing.</span>
            </p>
          ) : null}
          {others.length > 0 ? (
            <p className="w-full text-sm text-ink-2" data-compare={ids.join(',')}>
              {inComparison ? 'In your comparison with ' : 'Comparing '}
              {others.map((m) => m.name).join(', ')}.{' '}
              {ids.length < COMPARE_MAX ? (
                <Link href={exploreHref(ids)} className="link">
                  Pick another from the table
                </Link>
              ) : null}
            </p>
          ) : null}
        </div>
      </header>

      <div className="place-grid mt-10 md:mt-12">
        <PartyFinding
          record={record}
          lastName={name}
          isCurrent={card.isCurrent}
          colleague={
            shared && colleague && shared.sharedVotes > 0 && card.state
              ? {
                  name: colleague.fullName,
                  state: placeName(card.state.toLowerCase()),
                  agreed: shared.agreed,
                  compared: shared.sharedVotes,
                }
              : null
          }
          sources={sources}
        />
        <dl className="member-facts">
          <Fact
            label="Votes missed"
            note={missed.note}
            value={missed.value}
            empty={missed.empty}
            noteAlways
            raw={['missedVoteRate', card.missedVoteRate]}
            href="#votes"
          />
          {shared && colleague && shared.rate !== null ? (
            <Fact
              label={`Voted the same way as ${colleague.fullName}`}
              note={`${outOfVotes(shared.agreed, shared.sharedVotes)} both of them cast${shared.congress ? `, ${congressName(shared.congress)}` : ''}`}
              value={formatShare(shared.rate)}
              raw={['sharedVoteRate', shared.rate]}
              href={`/state/${card.state?.toLowerCase()}`}
            />
          ) : null}
          <Fact
            label="Campaign money raised"
            note={card.moneyCycle ? `${card.moneyCycle} election cycle` : null}
            value={formatCents(card.totalReceiptsCents, { compact: true })}
            empty="None on file"
            raw={['totalReceiptsCents', card.totalReceiptsCents]}
            href="#money"
          />
          <Fact
            label="Of that, from PACs"
            note="Committees run by companies, unions and causes"
            value={formatShare(card.pacShare)}
            empty="None on file"
            raw={['pacShare', card.pacShare]}
            href="#money"
          />
          <Fact
            label="From small donors"
            note={`People who gave $200 or less${card.smallDollarAsOf ? `, through ${formatDate(card.smallDollarAsOf)}` : ''}`}
            value={formatShare(card.smallDollarShare)}
            empty="None on file"
            raw={['smallDollarShare', card.smallDollarShare]}
            href="#money"
          />
          {card.promiseKeptRate !== null ? (
            <Fact
              label="Promises kept"
              note={`Of ${card.promisesRated} rated`}
              value={formatShare(card.promiseKeptRate)}
              raw={['promiseKeptRate', card.promiseKeptRate]}
              href="#promises"
            />
          ) : null}
        </dl>
      </div>

      <LatestVotes record={record} />

      <nav aria-label="On this page" className="section-nav mt-12">
        {sections.map((s) => (
          <a key={s.id} href={`#${s.id}`}>
            {s.label}
          </a>
        ))}
      </nav>

      <div className="mt-10 min-w-0 space-y-16">
        <Boundary fallback={<SectionFallback id="votes" title="Votes" />}>
          <VotesSection
            slug={slug}
            area={area}
            page={votesPage}
            congress={congress}
            nominees={firstParam(query.nominees) === '1'}
            member={{ name, state: card.state }}
          />
        </Boundary>
        <Boundary fallback={<SectionFallback id="money" title="Money" />}>
          <MoneySection slug={slug} cycle={cycle} />
        </Boundary>
        {!tracked ? null : saidNothing ? (
          <ProfileSection id="promises" title="Promises and platform">
            <p className="text-ink-2" data-promises data-value="[0,0,0,null]">
              No campaign promises have been curated for this member yet.{' '}
              <span id="platform" data-platform="none" data-value="[]">
                No stated platform positions have been curated for this member yet.
              </span>
            </p>
          </ProfileSection>
        ) : (
          <>
            <Boundary fallback={<SectionFallback id="promises" title="Promises" />}>
              <PromisesSection slug={slug} />
            </Boundary>
            <Boundary fallback={<SectionFallback id="platform" title="Platform and record" />}>
              <PlatformSection slug={slug} platform={platform} />
            </Boundary>
          </>
        )}

        <ProfileSection
          id="career"
          title="Career"
          lede="Terms served and campaigns run, across offices, from the earliest on record."
        >
          {terms.length === 0 && candidacies.length === 0 ? (
            <p className="text-ink-2">No terms or campaigns on record.</p>
          ) : (
            <CareerTimeline
              terms={terms}
              campaigns={candidacies}
              asOfYear={new Date(card.refreshedAt).getUTCFullYear()}
            />
          )}
          <SourceList notes={careerNotes} />
        </ProfileSection>
        <Boundary fallback={<SectionFallback id="scores" title="Scores" />}>
          <ScoresSection
            slug={slug}
            name={person.fullName}
            chamber={card.chamber}
            congress={card.ideologyCongress}
          />
        </Boundary>
        <ProfileSection
          id="records"
          title="Source records"
          lede="This member in the official records, by their ID in each, and the sources behind the top of this page."
        >
          <div className="grid gap-x-12 gap-y-6 lg:grid-cols-2">
            <div className="min-w-0">
              {identifiers.length > 0 ? (
                <dl className="border-t border-rule text-sm">
                  {identifiers.map((id) => {
                    const link = IDENTIFIER_LINKS[id.scheme];
                    // Demo identifiers are invented: no link to a real record page.
                    const href = link && !DEMO_BUILD ? safeHref(link.href(id.value)) : null;
                    return (
                      <div
                        key={`${id.scheme}-${id.value}`}
                        className="flex flex-wrap justify-between gap-x-6 border-b border-rule py-2"
                      >
                        <dt>
                          {href && link ? (
                            <a className="link" href={href} rel="noreferrer">
                              {link.label}
                            </a>
                          ) : (
                            id.scheme
                          )}
                        </dt>
                        <dd className="num break-all text-ink-3">{id.value}</dd>
                      </div>
                    );
                  })}
                </dl>
              ) : (
                <p className="text-sm text-ink-3">
                  No external record identifiers on file for this member.
                </p>
              )}
              <SourceList notes={headerNotes} title="Sources for the top of the page" />
              <p className="mt-4 text-xs text-ink-3">
                Summary figures rebuilt {formatDate(card.refreshedAt)}.
              </p>
            </div>
            <MemberDistrictMap slug={slug} />
          </div>
        </ProfileSection>
      </div>
    </div>
  );
}

/** `raw` is the field behind the value, exposed as `data-fact` / `data-value`. */
function Fact({
  label,
  note,
  value,
  empty = 'No data',
  raw,
  href,
  noteAlways = false,
}: {
  label: string;
  note: string | null;
  value: ReactNode;
  empty?: string;
  raw: [field: string, value: number | null];
  /** Where the figure is explained and sourced; the label links to it. */
  href: string;
  /** The note also explains a figure that is not given. */
  noteAlways?: boolean;
}) {
  return (
    <div data-fact={raw[0]} data-value={JSON.stringify(raw[1])}>
      <dt>
        <a href={href} className="link">
          {label}
        </a>
        {note && (noteAlways || raw[1] !== null) ? (
          <span className="block text-sm text-ink-2">{note}</span>
        ) : null}
      </dt>
      <dd className={value === null ? 'text-ink-3' : 'num member-fact-value'}>{value ?? empty}</dd>
    </div>
  );
}
