import type { CapabilityOutput } from '@civic-ledger/core';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AttendanceStrip } from '@/components/charts/attendance-strip';
import { PartyBreakdown } from '@/components/charts/party-breakdown';
import { FullTitle } from '@/components/full-title';
import { Pagination } from '@/components/pagination';
import { ScrollRegion } from '@/components/scroll-region';
import { SourceList, SourceMark, SourceNotes } from '@/components/sources';
import { type Attendance, monthLabel } from '@/lib/attendance';
import { votePath } from '@/lib/congress';
import {
  formatDate,
  formatNumber,
  formatShare,
  rollCallNumber,
  safeHref,
  shortTitle,
} from '@/lib/format';
import { POSITION_LABEL } from '@/lib/labels';
import { speakerNote, VOTE_KEY_CLASS } from '@/lib/vote';
import { votePurpose, voteTitle } from '@/lib/vote-name';
import { congressName, partialRecordNote, RATE_HELP, type VoteFigures } from '@/lib/vote-record';
import { read } from '@/server/capabilities';
import { sourceInfos } from '@/server/sources';
import { CongressTabs, NoVotesYet } from './congress-tabs';
import { ProfileSection } from './section';

const PAGE_SIZE = 10;
const NO_VOTES: Pick<Votes, 'items' | 'total'> = { items: [], total: 0 };

/** The latest vote on a nominee, and how many there are. */
const latestNominee = async (slug: string, congress: number | null) =>
  congress === null
    ? NO_VOTES
    : read('votes.list', { slug, congress, nominations: 'only', limit: 1 });

export async function VotesSection({
  slug,
  area,
  page,
  congress: requested,
  nominees: askedNominees = false,
  member,
}: {
  slug: string;
  area: string | null;
  page: number;
  /** Asked for in the address; one the member has no record of is ignored. */
  congress: number | null;
  /** Show the votes on the President's nominees, which the usual list leaves out. */
  nominees?: boolean;
  member: { name: string; state: string | null };
}) {
  const [areas, sources, usual] = await Promise.all([
    read('policy.areas', {}),
    sourceInfos(),
    read('votes.attendance', { slug }),
  ]);
  const activeArea = areas.items.find((a) => a.id === area) ?? null;
  const { congresses } = usual;
  // Someone who has only just arrived has no usual Congress, only the one they sit in.
  const opens = usual.congress ?? congresses[0]?.congress ?? null;
  const congress = congresses.some((c) => c.congress === requested) ? requested : opens;
  const nomineeVotes = latestNominee(slug, congress);
  // With none to show, the usual list answers: a representative votes on no nominee.
  const onlyNominees = askedNominees && (await nomineeVotes).total > 0;
  const [votes, nominees, attendance] = await Promise.all([
    // Most former members have no Congress on file, so there is no vote to look for.
    congress === null
      ? NO_VOTES
      : read('votes.list', {
          slug,
          congress,
          ...(activeArea ? { policyArea: activeArea.id } : {}),
          nominations: onlyNominees ? 'only' : 'exclude',
          limit: PAGE_SIZE,
          offset: Math.min((Math.max(page, 1) - 1) * PAGE_SIZE, 100_000),
        }),
    nomineeVotes,
    congress === null || congress === usual.congress
      ? usual
      : read('votes.attendance', { slug, congress }),
  ]);
  const notes = new SourceNotes('votes', sources);
  const attendanceMark = notes.cite(attendance.provenance);
  const figures: VoteFigures = {
    ...attendance.totals,
    congress,
    status: attendance.totals.missedRateStatus,
    rate: attendance.totals.missedRate,
  };
  const notYet = congress !== null && figures.eligible === 0;
  const earlier = congresses.find((c) => c.eligible > 0);
  const partial = partialRecordNote(figures, {
    ...member,
    inHouse: attendance.chambers.includes('house'),
  });
  const href = (next: {
    area?: string | null;
    page?: number;
    congress?: number;
    nominees?: boolean;
  }) => {
    const params = new URLSearchParams();
    const c = next.congress ?? congress;
    if (c !== null && c !== opens) params.set('congress', String(c));
    const a = next.area === undefined ? activeArea?.id : next.area;
    if (a) params.set('area', a);
    if (!a && (next.nominees ?? onlyNominees)) params.set('nominees', '1');
    if (next.page && next.page > 1) params.set('vpage', String(next.page));
    const query = params.toString();
    return `/people/${slug}${query ? `?${query}` : ''}#votes`;
  };

  return (
    <ProfileSection
      id="votes"
      title="Votes"
      lede={
        congress === null ? (
          'No recorded roll-call votes for this member.'
        ) : notYet ? undefined : (
          <>
            <MissedSummary totals={attendance.totals} congress={congress} /> Newest first; positions
            as recorded by Voteview.
          </>
        )
      }
    >
      <CongressTabs
        congresses={congresses}
        shown={congress}
        hrefFor={(c) => href({ congress: c, area: null, nominees: false })}
      />
      {notYet ? (
        <NoVotesYet
          congress={congress}
          name={member.name}
          earlier={
            earlier
              ? {
                  congress: earlier.congress,
                  href: href({ congress: earlier.congress, area: null, nominees: false }),
                }
              : null
          }
        />
      ) : null}
      {partial.length > 0 ? (
        <div className="record-note mb-8" role="note" data-partial-record>
          <h3 className="font-semibold">Why there is no missed-vote rate here</h3>
          {partial.map((text) => (
            <p key={text} className="mt-1.5 text-sm text-ink-2">
              {text}
            </p>
          ))}
          <p className="mt-1.5 text-sm">
            <Link className="link inline-flex min-h-9 items-center" href={RATE_HELP}>
              The rule, and its source
            </Link>
          </p>
        </div>
      ) : null}
      {attendance.months.length > 0 && !notYet ? (
        <div className="mb-10">
          <AttendanceStrip attendance={attendance} />
          <p className="mt-3 max-w-3xl text-sm text-ink-3">
            Eligible votes are the roll-call positions on file for this member in the Congress (yea,
            nay, present and not voting), the same count as above. Missed means recorded as not
            voting.
            <SourceMark notes={notes} n={attendanceMark} />
            {attendance.throughMonth
              ? ` Months run through ${monthLabel(attendance.throughMonth)}, the latest month with a roll call on file.`
              : ''}
          </p>
        </div>
      ) : null}

      {votes.total > 0 || (activeArea && !notYet) ? (
        <details className="disclosure" open={activeArea !== null}>
          <summary>
            {activeArea ? `Showing ${activeArea.name}. Change the area` : 'Pick a policy area'}
          </summary>
          <nav
            aria-label="Filter votes by policy area"
            className="flex flex-wrap gap-x-6 border-b border-rule text-sm"
          >
            <AreaLink
              href={href({ area: null, nominees: false })}
              current={activeArea === null && !onlyNominees}
            >
              All areas
            </AreaLink>
            {areas.items
              .filter((a) => a.rollcallCount > 0)
              .map((a) => (
                <AreaLink key={a.id} href={href({ area: a.id })} current={activeArea?.id === a.id}>
                  {a.name}
                </AreaLink>
              ))}
          </nav>
        </details>
      ) : null}

      {activeArea || notYet ? null : (
        <NomineeVotes
          nominees={nominees}
          shown={onlyNominees}
          href={href({ nominees: !onlyNominees })}
        />
      )}

      {notYet || congress === null ? null : votes.items.length === 0 ? (
        <EmptyVotes
          total={votes.total}
          kind={
            activeArea
              ? `roll calls on ${activeArea.name} bills`
              : nominees.total > 0
                ? 'other roll calls'
                : 'roll calls'
          }
          congress={congress}
          first={href({})}
        />
      ) : (
        <ScrollRegion label="Roll calls" className="mt-6">
          <table className="w-full text-sm sm:min-w-[44rem]">
            <caption className="sr-only">
              {activeArea ? `${activeArea.name} roll calls` : 'Roll calls'}
              {congress ? `, ${congressName(congress)}` : ''}, with this member’s position
            </caption>
            <thead>
              <tr className="border-b border-control text-left text-ink-2">
                <th scope="col" className="hidden py-2 pr-4 font-semibold sm:table-cell">
                  Date
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Measure
                </th>
                <th scope="col" className="hidden py-2 pr-4 font-semibold sm:table-cell">
                  Result
                </th>
                <th scope="col" className="hidden py-2 pr-4 text-right font-semibold sm:table-cell">
                  Yea–Nay
                </th>
                <th scope="col" className="py-2 font-semibold">
                  Position
                </th>
              </tr>
            </thead>
            <tbody>
              {votes.items.map((v) => (
                <VoteRow
                  key={`${v.rollcall.chamber}-${v.rollcall.congress}-${v.rollcall.number}`}
                  vote={v}
                  notes={notes}
                />
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}

      <VotePages votes={votes} page={page} hrefFor={(p) => href({ page: p })} />

      {votes.items.length > 0 ? (
        <p className="mt-4 max-w-3xl text-sm text-ink-3">
          “How each party voted” counts each member under the party they belonged to on the day of
          the vote.
        </p>
      ) : null}

      <SourceList notes={notes} />
    </ProfileSection>
  );
}

type Votes = CapabilityOutput<'votes.list'>;

/** Page numbers, but not under an empty page: "49,901–12 of 12" says nothing. */
function VotePages({
  votes,
  page,
  hrefFor,
}: {
  votes: Pick<Votes, 'items' | 'total'>;
  page: number;
  hrefFor: (page: number) => string;
}) {
  if (votes.items.length === 0 || votes.total <= PAGE_SIZE) return null;
  return (
    <div className="mt-4">
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={votes.total}
        hrefFor={hrefFor}
        label="Vote pages"
      />
    </div>
  );
}

/** One line in place of the nominees a senator votes on, often several times each, by the hundred. */
function NomineeVotes({
  nominees,
  shown,
  href,
}: {
  nominees: Pick<Votes, 'items' | 'total'>;
  shown: boolean;
  href: string;
}) {
  const [latest] = nominees.items;
  if (!latest) return null;
  const count = (
    <span className="font-semibold text-ink" data-nominee-votes={nominees.total}>
      {formatNumber(nominees.total)} {nominees.total === 1 ? 'vote' : 'votes'} on the President’s
      nominees
    </span>
  );
  return (
    <p className="mt-6 max-w-3xl text-ink-2">
      {shown ? (
        <>These are the {count}, including votes to end debate on them. </>
      ) : (
        <>
          {count} {nominees.total === 1 ? 'is' : 'are'} listed apart. The latest:{' '}
          {shortTitle(voteTitle(latest)).text}
          {latest.position ? ` (${POSITION_LABEL[latest.position]})` : ''}.{' '}
        </>
      )}
      <Link href={href} scroll={false} className="link inline-flex min-h-9 items-center">
        {shown ? 'Back to every other vote' : 'See all nominee votes'}
      </Link>
    </p>
  );
}

function EmptyVotes({
  total,
  kind,
  congress,
  first,
}: {
  total: number;
  kind: string;
  congress: number;
  first: string;
}) {
  if (total === 0)
    return (
      <p className="mt-6 text-ink-2">
        No {kind} for this member in the {congressName(congress)}.
      </p>
    );
  return (
    <p className="mt-6 text-ink-2">
      {total === 1 ? 'There is only 1 vote' : `There are only ${formatNumber(total)} votes`} here,
      so this page is empty.{' '}
      <Link href={first} className="link">
        Go to the first page
      </Link>
    </p>
  );
}

function VoteRow({ vote: v, notes }: { vote: Votes['items'][number]; notes: SourceNotes }) {
  const { bill, rollcall } = v;
  const title = voteTitle(v);
  const purpose = votePurpose(v);
  const note = speakerNote(rollcall, v.sourceTally);
  const titleHref = safeHref(bill ? bill.url : v.officialUrl);
  const recordHref = safeHref(v.officialUrl);
  const record = (
    <>
      {rollcall.chamber === 'senate' ? 'Senate' : 'House'} roll call{' '}
      <span className="num">{rollCallNumber(rollcall)}</span>
    </>
  );
  return (
    <tr
      className="border-b border-rule align-top"
      data-rollcall={`${rollcall.chamber}.${rollcall.congress}.${rollcall.number}`}
      data-value={JSON.stringify([v.position, v.tally.yea, v.tally.nay])}
    >
      <td className="num hidden py-2.5 pr-4 whitespace-nowrap text-ink-2 sm:table-cell">
        {formatDate(rollcall.voteDate)}
      </td>
      <td className="py-2.5 pr-4">
        {titleHref ? (
          <a className="link" href={titleHref} rel="noreferrer">
            {shortTitle(title).text}
          </a>
        ) : (
          shortTitle(title).text
        )}
        {purpose ? (
          <span className="mt-0.5 block text-ink-2">Purpose: {shortTitle(purpose).text}</span>
        ) : null}
        {note && <span className="mt-0.5 block text-ink-2">{note}</span>}
        <span className="mt-0.5 block text-xs text-ink-3">
          {bill ? `${bill.billType.toUpperCase()} ${bill.number} · ` : ''}
          {recordHref && bill ? (
            <a className="link" href={recordHref} rel="noreferrer">
              {record}
            </a>
          ) : (
            record
          )}
          {v.policyArea ? ` · ${v.policyArea.name}` : ''}
          {title === rollcall.question ? '' : ` · ${rollcall.question}`}
          <SourceMark notes={notes} n={notes.cite(rollcall.provenance)} />
        </span>
        <span className="num mt-1 block text-xs text-ink-2 sm:hidden">
          {formatDate(rollcall.voteDate)} · {rollcall.result} · Yea–Nay {v.tally.yea}–{v.tally.nay}
        </span>
        <a className="link text-sm" href={votePath(rollcall)}>
          See the roll call
        </a>
        <FullTitle title={title} />
        <PartyBreakdown byParty={v.byParty} tally={v.tally} placement="row" />
      </td>
      <td className="hidden py-2.5 pr-4 text-ink-2 sm:table-cell">{rollcall.result}</td>
      <td className="num hidden py-2.5 pr-4 text-right whitespace-nowrap text-ink-2 sm:table-cell">
        {v.tally.yea}–{v.tally.nay}
      </td>
      <td className="py-2.5 font-semibold whitespace-nowrap">
        {v.position ? (
          <span className="inline-flex items-center gap-2" data-position={v.position}>
            <span aria-hidden="true" className={`vote-key ${VOTE_KEY_CLASS[v.position]}`} />
            {POSITION_LABEL[v.position]}
          </span>
        ) : (
          <span className="font-normal text-ink-3">No record</span>
        )}
      </td>
    </tr>
  );
}

/** The record's one-line summary: a rate only where the record supports one. */
function MissedSummary({ totals, congress }: { totals: Attendance['totals']; congress: number }) {
  const { held, eligible, missed, missedRate, missedRateStatus } = totals;
  const where = `roll calls in the ${congressName(congress)}`;
  if (missedRateStatus === 'partial')
    return (
      <>
        On record for <span className="num font-semibold text-ink">{formatNumber(eligible)}</span>{' '}
        of <span className="num">{formatNumber(held)}</span> {where}.
      </>
    );
  return (
    <>
      Missed{' '}
      <span className="num font-semibold text-ink">
        {missedRate !== null
          ? formatShare(missedRate)
          : missed === 0
            ? 'none'
            : formatNumber(missed)}
      </span>{' '}
      of <span className="num">{formatNumber(eligible)}</span> {where}
      {missedRate === null ? ', too few for a rate' : ''}.
    </>
  );
}

function AreaLink({
  href,
  current,
  children,
}: {
  href: string;
  current: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={current ? 'true' : undefined}
      className={`-mb-px inline-flex min-h-11 items-center border-b-[3px] ${
        current
          ? 'border-accent font-semibold text-ink'
          : 'border-transparent text-ink-2 hover:border-rule hover:text-ink'
      }`}
    >
      {children}
    </Link>
  );
}
