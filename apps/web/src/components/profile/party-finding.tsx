import type { CapabilityOutput } from '@civic-ledger/core';
import { type SourceInfo, SourceList, SourceMark, SourceNotes } from '@/components/sources';
import { ShareButton } from '@/components/states/share-button';
import { VoteMarks } from '@/components/states/vote-marks';
import {
  formatDate,
  formatNumber,
  formatShare,
  rollCallNumber,
  safeHref,
  shortTitle,
} from '@/lib/format';
import { partyMembers, partySentence } from '@/lib/party-record';
import { ENOUGH_VOTES, outOfVotes } from '@/lib/state-finding';
import { speakerNote } from '@/lib/vote';
import { congressBegan, congressName, noVotesYet } from '@/lib/vote-record';

type Record = CapabilityOutput<'votes.record'>;
type Vote = Record['votes'][number];

const SAID: { [position: string]: string } = { yea: 'yes', nay: 'no' };
const HOUSE = { senate: 'Senate', house: 'House' } as const;

/** The page's one plain statement: how often this member left most of their party. */
export function PartyFinding({
  record,
  lastName,
  isCurrent,
  colleague = null,
  sources,
}: {
  record: Record;
  lastName: string;
  isCurrent: boolean;
  /** The state's other senator: the comparison to lead with when the party one is not made. */
  colleague?: { name: string; state: string; agreed: number; compared: number } | null;
  sources: readonly SourceInfo[];
}) {
  const {
    person,
    congress,
    seated,
    firstOnFile,
    chamber,
    party,
    compared,
    withParty,
    rate,
    votes,
  } = record;
  if (congress === null || chamber === null) {
    return (
      <section aria-labelledby="finding" className="finding" data-party-finding="none">
        <h2 id="finding" className="finding-title">
          {isCurrent ? `${noVotesYet(seated)}.` : `We have no votes on file for ${lastName}.`}
        </h2>
        <p className="mt-3 max-w-prose text-ink-2">
          {isCurrent
            ? `The ${congressName(seated)} began on ${congressBegan(seated)}. ${lastName}’s votes will lead this page once our source, Voteview, publishes them.`
            : firstOnFile === null
              ? 'No roll calls are loaded.'
              : `Roll calls here start with the ${congressName(firstOnFile)}, on ${congressBegan(firstOnFile)}. Members who left before then have none.`}
        </p>
      </section>
    );
  }
  const notes = new SourceNotes('finding', sources);
  const mark = notes.cite(votes.at(-1)?.provenance);
  const inCongress = congressName(congress);
  // The seated Congress has begun, and this sentence still counts the one before it.
  const waiting = isCurrent && congress < seated && (
    <>
      {' '}
      The {congressName(seated)} has too few votes to count yet;{' '}
      <a className="link" href={`/people/${person.slug}?congress=${seated}#votes`}>
        see what it has
      </a>
      .
    </>
  );
  if (!party || rate === null) {
    return (
      <section aria-labelledby="finding" className="finding" data-party-finding="uncompared">
        <h2 id="finding" className="finding-title">
          {colleague ? (
            <>
              {lastName} voted the same way as {colleague.name}, {colleague.state}’s other senator,
              on <strong>{outOfVotes(colleague.agreed, colleague.compared)}</strong>.
            </>
          ) : (
            <>
              {lastName} voted yes or no on <strong>{formatNumber(votes.length)} votes</strong> in
              the {HOUSE[chamber]}.
            </>
          )}
        </h2>
        <p className="mt-3 max-w-prose text-ink-2">
          {inCongress}.
          <SourceMark notes={notes} n={mark} /> We do not compare {lastName} with a party: too few
          members share the same label for “most of the party” to mean anything.
          {waiting}
        </p>
        <div className="finding-actions">
          <ShareButton path={`/people/${person.slug}`} title={`${person.fullName} on Tabulist`} />
        </div>
        <SourceList notes={notes} />
      </section>
    );
  }
  const most = partyMembers(party);
  const { before, count } = partySentence(lastName, { party, compared, withParty });
  const sentence = `${before} ${count}.`;
  const against = compared - withParty;
  const counted = votes.filter((v) => v.same !== null);
  // The filled squares are the headline's number, whichever way the sentence points.
  const pointsAway = against > 0;
  const words = [`Voted against most ${most}`, `Voted with most ${most}`] as const;
  return (
    <section
      aria-labelledby="finding"
      className="finding"
      data-party-finding="compared"
      data-against={against}
      data-compared={compared}
    >
      <h2 id="finding" className="finding-title">
        {before} <strong>{count}</strong>.
      </h2>
      <p className="mt-3 text-ink-2">
        {inCongress}. That is {formatShare(pointsAway ? against / compared : 1)} of the votes we can
        compare.
        <SourceMark notes={notes} n={mark} />
        {compared < ENOUGH_VOTES && ` Only ${formatNumber(compared)}, too few to say much.`}
        {waiting}
      </p>
      <VoteMarks
        marks={counted.map((v) => ({
          hit: v.same !== pointsAway,
          date: v.rollcall.voteDate,
        }))}
        hit={pointsAway ? words[0] : words[1]}
        miss={pointsAway ? words[1] : words[0]}
        chamber={HOUSE[chamber]}
        label={sentence}
      />
      <div className="finding-actions">
        <ShareButton path={`/people/${person.slug}`} title={sentence} />
        {latestVoteLists(record).length > 0 ? (
          <a className="link" href="#latest">
            See the latest ones
          </a>
        ) : null}
      </div>
      <details className="finding-how">
        <summary>What this counts</summary>
        <p>
          {record.definition} It includes nominations, amendments and procedural votes as well as
          bills. It says how often the member and the party split, not why.
        </p>
        <SourceList notes={notes} />
      </details>
    </section>
  );
}

function latestVoteLists(record: Record) {
  if (record.congress === null) return [];
  const newest = [...record.votes].reverse();
  const inCongress = congressName(record.congress);
  return [
    {
      id: 'split',
      title: record.party
        ? `Latest votes against most ${partyMembers(record.party)}, ${inCongress}`
        : '',
      votes: newest.filter((v) => v.same === false),
    },
    {
      id: 'passage',
      title: `Latest votes on whether to pass a bill or resolution, ${inCongress}`,
      votes: newest.filter((v) => v.finalPassage),
    },
  ].filter((list) => list.votes.length > 0);
}

/** What the member did lately: where they left the party, and how they voted on passing bills. */
export function LatestVotes({ record, count = 4 }: { record: Record; count?: number }) {
  const lists = latestVoteLists(record);
  if (lists.length === 0) return null;
  // One line per measure: a bill can take several votes in a row.
  const oncePerTitle = (votes: Vote[]) =>
    votes.filter((v, i) => !v.title || votes.findIndex((o) => o.title === v.title) === i);
  return (
    <section
      id="latest"
      aria-label="Latest votes"
      className="mt-12 grid scroll-mt-16 gap-x-12 gap-y-10 md:mt-16 lg:grid-cols-2"
    >
      {lists.map((list) => (
        <div key={list.id} data-latest={list.id}>
          <h2 className="subsection-title">{list.title}</h2>
          <ul className="mt-3 border-t border-rule">
            {oncePerTitle(list.votes)
              .slice(0, count)
              .map((v) => (
                <MemberVote key={`${v.rollcall.session}-${v.rollcall.number}`} vote={v} />
              ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function MemberVote({ vote }: { vote: Vote }) {
  const { rollcall, party, partyTally, tally } = vote;
  const title = shortTitle(vote.title ?? rollcall.question ?? 'Roll call', 130);
  const href = safeHref(vote.officialUrl);
  const note = speakerNote(rollcall, tally, ['Yes', 'No']);
  // The date beside it says which session; the record's own number is enough here.
  const name = `${HOUSE[rollcall.chamber]} roll call ${rollCallNumber({ ...rollcall, session: null })}`;
  const totals =
    vote.same !== null && party && partyTally
      ? `${partyMembers(party)}: ${formatNumber(partyTally.yea)} yes, ${formatNumber(partyTally.nay)} no.`
      : tally.yea !== null && tally.nay !== null
        ? `All members: ${formatNumber(tally.yea)} yes, ${formatNumber(tally.nay)} no.`
        : null;
  return (
    <li className="member-vote">
      <b className="member-vote-said">{SAID[vote.position] ?? vote.position}</b>
      <div className="min-w-0">
        <p className="font-medium">{title.text}</p>
        <p className="mt-1 text-sm text-ink-2">
          {totals} {vote.title && rollcall.question ? `${rollcall.question}. ` : ''}
          {formatDate(rollcall.voteDate)}.{' '}
          {href ? (
            <a className="link" href={href} rel="noreferrer">
              {name}
            </a>
          ) : (
            name
          )}
        </p>
        {note && <p className="mt-1 text-sm text-ink-2">{note}</p>}
      </div>
    </li>
  );
}
