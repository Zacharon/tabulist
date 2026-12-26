'use client';

import type { CongressFile } from '@civic-ledger/core';
import { useEffect, useRef, useState } from 'react';
import { billPath, easternDay, matchesVote, votePath, weekOf } from '@/lib/congress';
import { formatDate, rollCallNumber, shortTitle } from '@/lib/format';
import { VOTE_PARTS } from '@/lib/vote';
import { POSITION_CODES } from '../../../../../packages/core/src/position-codes';
import { Delegation } from './delegation';
import { Details } from './details';
import { Quiz } from './quiz';
import type { Member, Vote } from './types';

export function Congress() {
  const [data, setData] = useState<CongressFile>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    fetch('/data/v1/congress.json', { signal: abort.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const result: CongressFile = await response.json();
        if (!Array.isArray(result.votes) || !Array.isArray(result.members)) throw new Error();
        setData(result);
      })
      .catch(() => {
        if (!abort.signal.aborted) setError(true);
      });
    return () => abort.abort();
  }, []);
  if (error)
    return (
      <div role="alert">
        The voting records could not be loaded.{' '}
        <button type="button" className="link" onClick={() => window.location.reload()}>
          Try again
        </button>
      </div>
    );
  if (!data)
    return (
      <>
        <h1 className="page-title">How did my members vote?</h1>
        <p className="mt-4" role="status">
          Loading the House and Senate records…
        </p>
        <noscript>
          This view requires JavaScript.{' '}
          <a className="link" href="/explore">
            Browse member profiles
          </a>{' '}
          or{' '}
          <a className="link" href="/data/v1/congress.json">
            download the voting records
          </a>
          .
        </noscript>
      </>
    );
  return <RecordBook {...data} />;
}

const tabs = [
  ['week', 'This week in Congress'],
  ['all', 'All votes'],
  ['quiz', 'Take the quiz'],
] as const;
function RecordBook({ votes, members }: CongressFile) {
  const [selected, setSelected] = useState<Member[]>([]);
  const [route, setRoute] = useState(() => window.location.hash.slice(1) || 'week');
  const heading = useRef<HTMLHeadingElement>(null);
  const detail = route.startsWith('vote-') || route.startsWith('bill-');
  useEffect(() => {
    function change() {
      setRoute(window.location.hash.slice(1) || 'week');
      heading.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  return (
    <>
      <nav aria-label="Congress" className="flex flex-wrap gap-x-6 border-b border-rule mb-6">
        {tabs.map(([id, label]) => (
          <a
            key={id}
            href={'/congress#' + id}
            aria-current={route === id ? 'page' : undefined}
            className={
              'inline-flex items-center min-h-11 ' +
              (route === id ? 'font-semibold border-b-2 border-ink' : 'link')
            }
          >
            {label}
          </a>
        ))}
      </nav>
      <h1 ref={heading} tabIndex={-1} className="page-title mb-5">
        {detail
          ? route.startsWith('vote-')
            ? 'Roll call'
            : 'Bill record'
          : 'How did my members vote?'}
      </h1>
      <Delegation members={members} selected={selected} onSelect={setSelected} />
      <div className="mt-8">
        {detail && (
          <Details key={route} route={route} votes={votes} members={members} selected={selected} />
        )}
        <div hidden={route !== 'quiz'}>
          <Quiz votes={votes} selected={selected} />
        </div>
        {!detail && route !== 'quiz' && (
          <Feed key={route} votes={votes} selected={selected} weekly={route !== 'all'} />
        )}
      </div>
      <p className="mt-8 border-t border-rule pt-3 text-sm text-ink-2">
        Roll calls and positions from Voteview. Members reflect the current roster in this copy.{' '}
        <a className="link" href="/data/v1/congress.json" download>
          Download the records
        </a>{' '}
        ·{' '}
        <a className="link" href="/sources">
          Sources and coverage
        </a>
      </p>
    </>
  );
}

function Feed({ votes, selected, weekly }: { votes: Vote[]; selected: Member[]; weekly: boolean }) {
  const [term, setTerm] = useState('');
  const [chamber, setChamber] = useState('');
  const [limit, setLimit] = useState(12);
  const today = easternDay();
  const { monday, sunday } = weekOf(today);
  const period = weekly
    ? votes.filter(({ rollcall: r }) => r.voteDate >= monday && r.voteDate <= today)
    : votes;
  const shown = period.filter(
    (v) => (!chamber || v.rollcall.chamber === chamber) && (!term || matchesVote(v, term)),
  );
  const last = votes[0]?.rollcall.voteDate;
  return (
    <section aria-labelledby="feed-heading">
      <h2 id="feed-heading" className="section-title">
        {weekly ? 'This week in Congress' : 'All recorded votes'}
      </h2>
      <p className="mt-2 text-ink-2">
        {weekly && `${formatDate(monday)} – ${formatDate(sunday)}. `}
        {last && `Latest roll call on file: ${formatDate(last)}. `}Records may lag proceedings.
      </p>
      {weekly && !period.length ? (
        <p className="py-6">
          No roll calls on file for this week.{' '}
          <a className="link" href="/congress#all">
            See the latest votes
          </a>
        </p>
      ) : (
        <>
          <div className="grid sm:grid-cols-[1fr_auto] gap-3 my-5">
            <input
              type="search"
              aria-label="Filter votes"
              placeholder="Bill number, title or topic"
              className="field min-w-0"
              value={term}
              onChange={(e) => {
                setTerm(e.target.value);
                setLimit(12);
              }}
            />
            <select
              aria-label="Chamber"
              value={chamber}
              className="field"
              onChange={(e) => {
                setChamber(e.target.value);
                setLimit(12);
              }}
            >
              <option value="">Both chambers</option>
              <option value="house">House</option>
              <option value="senate">Senate</option>
            </select>
          </div>
          <p role="status" className="text-sm text-ink-2">
            {shown.length} {shown.length === 1 ? 'roll call' : 'roll calls'}
            {!shown.length ? ' match. Try a different chamber or search.' : ''}
          </p>
          <ol>
            {shown.slice(0, limit).map((v) => (
              <Entry key={v.line} vote={v} selected={selected} />
            ))}
          </ol>
          {limit < shown.length && (
            <button
              type="button"
              className="btn btn-secondary mt-4"
              onClick={() => setLimit(limit + 12)}
            >
              Show more votes
            </button>
          )}
        </>
      )}
    </section>
  );
}

const positions: Record<string, string> = Object.fromEntries(
  VOTE_PARTS.map((part) => [POSITION_CODES[part.position], part.label]),
);
function Entry({ vote: v, selected }: { vote: Vote; selected: Member[] }) {
  const { rollcall: r, bill, sourceTally } = v;
  const what = v.description || bill?.title || r.question;
  const relevant = selected.filter((m) => m.chamber === r.chamber);
  return (
    <li className="border-b border-rule py-5 grid gap-3 md:grid-cols-[2fr_1fr]">
      <div>
        <p className="text-sm text-ink-2">
          {formatDate(r.voteDate)} · {r.chamber === 'house' ? 'House' : 'Senate'} roll call{' '}
          {rollCallNumber(r)}
        </p>
        <a className="link text-lg font-semibold" href={votePath(r)}>
          {shortTitle(what).text}
        </a>
        <p>
          {what !== r.question && r.question + ' · '}
          {r.result} ·{' '}
          <span className="num">
            {sourceTally.yea} yea, {sourceTally.nay} nay
          </span>
        </p>
        {bill && (
          <a href={billPath(bill)} className="link inline-flex items-center min-h-11">
            View {bill.billType.toUpperCase()} {bill.number}
          </a>
        )}
      </div>
      <ul>
        {relevant.map((m) => (
          <li key={m.slug} className="flex justify-between gap-3 py-1">
            <a className="link" href={'/people/' + m.slug}>
              {m.name}
            </a>
            <strong>{positions[m.positions[v.line] ?? ''] ?? 'No record'}</strong>
          </li>
        ))}
      </ul>
    </li>
  );
}
