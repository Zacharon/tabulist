import Link from 'next/link';
import type { SourceInfo } from '@/components/sources';
import { SourceList, SourceMark, SourceNotes } from '@/components/sources';
import { formatNumber, formatShare, ordinal, partyAbbreviation } from '@/lib/format';
import { ENOUGH_VOTES, lastName, outOfVotes, possessive } from '@/lib/state-finding';
import { STATE_NAMES } from '@/lib/states';
import type { SharedVotes, StateRecord } from '@/server/state-record';
import { ShareButton } from './share-button';
import { VoteLine } from './vote-line';
import { VoteMarks } from './vote-marks';

interface Props {
  record: StateRecord;
  shared: SharedVotes;
  sources: readonly SourceInfo[];
  /** Said under the headline on Home, where the reader did not choose the state. */
  children?: React.ReactNode;
}

/** One checkable sentence about a state's two senators, with every vote it counts drawn. */
export function Finding({ record, shared, sources, children }: Props) {
  const state = STATE_NAMES[record.state] ?? record.state;
  const code = record.state.toLowerCase();
  const { a, b, agreed, sharedVotes, congress, rate } = shared;
  const names = [a, b].map((p) => {
    const party = partyAbbreviation(record.senators.find((s) => s.slug === p.slug)?.party ?? null);
    return party ? `${p.fullName} (${party})` : p.fullName;
  });
  if (sharedVotes === 0 || rate === null) {
    return (
      <section aria-labelledby="finding" className="finding" data-finding={record.state}>
        <h2 id="finding" className="finding-title">
          {possessive(state)} two senators have not both voted on a roll call yet.
        </h2>
        <p className="mt-3 text-ink-2">{names.join(' and ')}.</p>
      </section>
    );
  }
  const notes = new SourceNotes('finding', sources);
  const marks = shared.votes.slice(-1).map((v) => notes.cite(v.provenance));
  const sentence = `${possessive(state)} two senators voted the same way on ${outOfVotes(agreed, sharedVotes)}.`;
  return (
    <section
      aria-labelledby="finding"
      className="finding"
      data-finding={record.state}
      data-agreed={agreed}
      data-shared={sharedVotes}
    >
      <h2 id="finding" className="finding-title">
        {possessive(state)} two senators voted the same way on{' '}
        <strong>{outOfVotes(agreed, sharedVotes)}</strong>.
      </h2>
      <p className="mt-3 text-ink-2">
        {names.join(' and ')}, {congress ? `${ordinal(congress)} Congress` : 'latest votes'}. That
        is {formatShare(rate)} of the votes both of them cast.
        <SourceMark notes={notes} n={marks[0] ?? null} />
        {sharedVotes < ENOUGH_VOTES && ` Only ${formatNumber(sharedVotes)}, too few to say much.`}
      </p>
      {children}
      <VoteMarks
        marks={shared.votes.map((v) => ({ hit: v.same, date: v.rollcall.voteDate }))}
        hit="Voted the same way"
        miss="Voted differently"
        chamber="Senate"
        label={sentence}
      />
      <div className="finding-actions">
        <ShareButton path={`/state/${code}`} title={sentence} />
        <a className="link" href={`/state/${code}/card.png`} download={`tabulist-${code}.png`}>
          Save as a picture
        </a>
        <a className="link" href={`/state/${code}/votes.csv`} download={`tabulist-${code}.csv`}>
          Every vote, as a spreadsheet
        </a>
        <Link className="link" href={`/state/${code}#check`}>
          Check it yourself
        </Link>
      </div>
      <details className="finding-how">
        <summary>What this counts</summary>
        <p>
          {shared.definition} It includes nominations, amendments and procedural votes as well as
          bills, so it shows how often two senators voted alike, not how alike their views are.
        </p>
        <SourceList notes={notes} />
      </details>
    </section>
  );
}

/** The two senators' last few votes together and apart, each linked to the Senate's own page. */
export function RecentVotes({
  record,
  shared,
  count = 5,
}: {
  record: StateRecord;
  shared: SharedVotes;
  count?: number;
}) {
  if (shared.votes.length === 0) return null;
  const newest = [...shared.votes].reverse();
  const surname = (slug: string) =>
    lastName(record.senators.find((s) => s.slug === slug)?.sortName ?? slug);
  const lists = [
    {
      id: 'apart',
      title: 'Last times they voted differently',
      votes: newest.filter((v) => !v.same),
    },
    {
      id: 'together',
      title: 'Last times they voted the same way',
      votes: newest.filter((v) => v.same),
    },
  ].filter((l) => l.votes.length > 0);
  return (
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
      {lists.map((list) => (
        <div key={list.id}>
          <h3 className="subsection-title">{list.title}</h3>
          <ul className="mt-3 border-t border-rule">
            {list.votes.slice(0, count).map((v) => (
              <VoteLine
                key={`${v.rollcall.session}-${v.rollcall.number}`}
                vote={v}
                a={surname(shared.a.slug)}
                b={surname(shared.b.slug)}
              />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
