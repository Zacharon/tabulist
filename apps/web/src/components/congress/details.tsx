'use client';

import { useState } from 'react';
import { PartyBreakdown } from '@/components/charts/party-breakdown';
import { chamberLabel, formatDate, rollCallNumber, safeHref, seatLabel } from '@/lib/format';
import { changedVoteText, speakerNote, summarizeTally, VOTE_PARTS } from '@/lib/vote';
import { congressName } from '@/lib/vote-record';
import { changedVotesOn } from '../../../../../packages/core/src/changed-votes';
import { POSITION_CODES } from '../../../../../packages/core/src/position-codes';
import type { Member, Vote } from './types';

type Bill = NonNullable<Vote['bill']>;
const voteKey = ({ congress, chamber, number }: Vote['rollcall']) =>
  `vote-${congress}-${chamber}-${number}`;
const billKey = ({ congress, billType, number }: Bill) => `bill-${congress}-${billType}-${number}`;
const billLabel = (bill: Bill) => `${bill.billType.toUpperCase()} ${bill.number}`;
const rollLabel = (rc: Vote['rollcall']) =>
  `${chamberLabel(rc.chamber)} roll call ${rollCallNumber(rc)}`;

export function Details({
  votes,
  members,
  selected,
  route,
}: {
  votes: Vote[];
  members: Member[];
  selected: Member[];
  route: string;
}) {
  const vote = votes.find((v) => voteKey(v.rollcall) === route);
  if (vote) return <RollCall key={route} vote={vote} members={members} selected={selected} />;
  const actions = votes.filter((v) => v.bill && billKey(v.bill) === route);
  const bill = actions[0]?.bill;
  if (bill) return <BillRecord bill={bill} actions={actions} />;
  return (
    <p role="status">
      This record is missing from this copy.{' '}
      <a className="link" href="/congress">
        Browse available votes
      </a>
      .
    </p>
  );
}

function BillRecord({ bill, actions }: { bill: Bill; actions: Vote[] }) {
  const href = safeHref(bill.url);
  const policy = actions.find((v) => v.policyArea)?.policyArea;
  return (
    <article className="max-w-3xl [overflow-wrap:anywhere]">
      <p className="eyebrow">
        {billLabel(bill)} · {congressName(bill.congress)}
      </p>
      <h2 className="section-title mt-2">{bill.title}</h2>
      {policy && <p className="mt-2 text-ink-2">{policy.name}</p>}
      <p className="mt-3">
        {href ? (
          <a href={href} className="link" rel="noreferrer">
            Read the text, summary and status on Congress.gov
          </a>
        ) : (
          'No official bill link on file.'
        )}
      </p>
      <h3 className="subsection-title mt-8">Recorded votes on this measure</h3>
      <p className="mt-2 text-ink-2">
        These are the roll calls linked to this measure in our records. Some concern amendments or
        procedure. The latest result alone does not tell you whether it became law.
      </p>
      <ol className="mt-4 border-t-2 border-ink">
        {actions.map((v) => (
          <li className="border-b border-rule py-4" key={voteKey(v.rollcall)}>
            <p className="text-sm text-ink-2">
              {formatDate(v.rollcall.voteDate)} · {rollLabel(v.rollcall)}
            </p>
            <a
              className="link mt-1 inline-block font-semibold"
              href={`/congress#${voteKey(v.rollcall)}`}
            >
              {v.rollcall.question || rollLabel(v.rollcall)}
            </a>
            {v.description &&
              v.description !== v.rollcall.question &&
              v.description !== bill.title && <p className="mt-1">{v.description}</p>}
            <p className="num mt-1">
              {v.rollcall.result || 'Result unavailable'} · {v.sourceTally.yea} yea ·{' '}
              {v.sourceTally.nay} nay
            </p>
          </li>
        ))}
      </ol>
    </article>
  );
}

type RollCallProps = { vote: Vote; members: Member[]; selected: Member[] };

function RollCall({ vote, members, selected }: RollCallProps) {
  const { rollcall, bill, tally, sourceTally } = vote;
  const href = safeHref(vote.officialUrl);
  const title = rollcall.question || rollLabel(rollcall);

  const { sourceId, sourceKey, retrievedAt } = rollcall.provenance;
  return (
    <article className="max-w-3xl [overflow-wrap:anywhere]">
      <p className="eyebrow">
        {congressName(rollcall.congress)} · {formatDate(rollcall.voteDate)}
      </p>
      <h2 className="section-title mt-2">{title || rollLabel(rollcall)}</h2>
      {vote.description && vote.description !== title && <p className="mt-2">{vote.description}</p>}
      {bill && (
        <p className="mt-2 text-ink-2">
          Related measure ·{' '}
          <a className="link" href={`/congress#${billKey(bill)}`}>
            {billLabel(bill)}
          </a>
          {bill.title !== vote.description && ` · ${bill.title}`}
        </p>
      )}
      <p className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
        {href ? (
          <a href={href} rel="noreferrer" className="link">
            {rollLabel(rollcall)}
          </a>
        ) : (
          <span>{rollLabel(rollcall)} · No official link on file</span>
        )}
        {bill && (
          <a className="link" href={`/congress#${billKey(bill)}`}>
            All votes on {billLabel(bill)}
          </a>
        )}
      </p>
      <p className="mt-2 text-sm text-ink-3">
        <a href="/sources" className="link">
          Source
        </a>{' '}
        · {sourceId} · {sourceKey} · Retrieved {formatDate(retrievedAt)}
      </p>
      <h3 className="subsection-title mt-6">{rollcall.result || 'Result unavailable'}</h3>
      {summarizeTally(tally).total > 0 ? (
        <Positions vote={vote} members={members} selected={selected} />
      ) : (
        <p className="mt-2 text-ink-2">
          No votes are on file for this roll call. The last count on file is {sourceTally.yea} yea
          and {sourceTally.nay} nay.
        </p>
      )}
    </article>
  );
}

/** Everything that rests on how each member voted. */
function Positions({ vote, members, selected }: RollCallProps) {
  const { rollcall, tally, byParty, tallyCheck, sourceTally } = vote;
  const note = speakerNote(rollcall, sourceTally);
  const changes = changedVotesOn(rollcall);
  // A file from before the correction still has the source's own totals.
  const official = changes.some((c) => c.yea === sourceTally.yea && c.nay === sourceTally.nay);
  return (
    <>
      {note && <p className="mt-2 text-ink-2">{note}</p>}
      {changes.map((change) => (
        <p key={change.bioguide} className="mt-2 text-ink-2">
          {changedVoteText(change)}{' '}
          <a href={change.recordUrl} rel="noreferrer" className="link">
            Read it in the Congressional Record
          </a>
          .
        </p>
      ))}
      <dl className="mt-3 grid grid-cols-2 gap-3 border-t-2 border-ink pt-3 sm:grid-cols-4">
        {VOTE_PARTS.map((part) => (
          <div key={part.key}>
            <dt className="flex items-center gap-2 text-sm">
              <span aria-hidden="true" className={`vote-key ${part.className}`} />
              {part.label}
            </dt>
            <dd className="num text-2xl font-semibold">{tally[part.key]}</dd>
          </div>
        ))}
      </dl>
      {tallyCheck.status === 'differs_from_source' && (
        <p className="mt-3 text-sm text-ink-2">
          The {official ? chamberLabel(rollcall.chamber) : 'source'} reports {sourceTally.yea} yea
          and {sourceTally.nay} nay. The counts above come from individual records, which can be
          incomplete or coded differently.
        </p>
      )}
      {selected.length > 0 && (
        <section className="mt-6">
          <h3 className="subsection-title">Your members</h3>
          <p className="text-sm text-ink-2">
            Only the {rollcall.chamber === 'house' ? 'House' : 'Senate'} voted on this roll call.
          </p>
          <MemberList
            members={selected.filter(
              (m) => m.chamber === rollcall.chamber || position(m, vote.line),
            )}
            line={vote.line}
          />
        </section>
      )}
      <div className="overflow-x-auto">
        <PartyBreakdown byParty={byParty} tally={tally} placement="list" />
      </div>
      <Roll members={members} line={vote.line} />
    </>
  );
}

const position = (m: Member, line: number) =>
  VOTE_PARTS.find((p) => POSITION_CODES[p.position] === m.positions[line]);

function MemberList({ members, line }: { members: Member[]; line: number }) {
  return (
    <ul className="mt-2 border-t border-rule">
      {members.map((m) => {
        const part = position(m, line);
        return (
          <li
            key={m.slug}
            className="flex min-h-11 items-center justify-between gap-2 border-b border-rule py-2"
          >
            <span>
              <a href={`/people/${m.slug}`} className="link">
                {m.name}
              </a>{' '}
              <span className="text-sm text-ink-3">
                {seatLabel(m.chamber, m.state, m.district)}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2 text-sm font-semibold">
              {part && <span aria-hidden="true" className={`vote-key ${part.className}`} />}
              {part?.label ?? 'No record'}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Roll({ members, line }: { members: Member[]; line: number }) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState('');
  const [filter, setFilter] = useState('');
  const needle = query.trim().toLowerCase();
  // Someone serving in a different chamber today may have voted in this one earlier.
  const recorded = members.filter((m) => position(m, line));
  const matches = recorded
    .filter(
      (m) =>
        (!filter || position(m, line)?.key === filter) &&
        (!state || state === m.state) &&
        m.name.toLowerCase().includes(needle),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return (
    <section className="mt-8">
      <h3 className="subsection-title">How current members voted</h3>
      <p className="mt-2 text-sm text-ink-2">
        Only current members with a position on file appear below. Seats are shown as of this copy.
        The totals above include all recorded positions, even for members who have since left
        office.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <label className="min-w-0 flex-1 basis-60 text-sm">
          Member name
          <input
            type="search"
            className="field mt-1 block w-full"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label className="text-sm">
          State
          <select
            className="field mt-1 block"
            value={state}
            onChange={(e) => setState(e.target.value)}
          >
            <option value="">All states</option>
            {[...new Set(recorded.map((m) => m.state))].sort().map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Position
          <select
            className="field mt-1 block"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">All positions</option>
            {VOTE_PARTS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="num mt-3 text-sm text-ink-2" role="status">
        {matches.length} of {recorded.length} shown
      </p>
      <MemberList members={matches} line={line} />
    </section>
  );
}
