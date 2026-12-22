import Link from 'next/link';
import { formatNumber, formatShare } from '@/lib/format';
import { ENOUGH_VOTES, type Pair } from '@/lib/state-finding';
import { STATE_NAMES } from '@/lib/states';

interface StatePair extends Pair {
  senators: readonly { party: string | null }[];
}

const NO_SENATORS = ['AS', 'DC', 'GU', 'MP', 'PR', 'VI'];
const BANDS = Array.from({ length: 10 }, (_, i) => i);

const band = (rate: number) => Math.min(9, Math.floor(rate * 10));

/** Every state as a link, sorted into ten bands by how often its senators agreed. */
export function StateAgreement({ pairs }: { pairs: readonly StatePair[] }) {
  const ranked = pairs.filter((p) => p.rate !== null && p.sharedVotes >= ENOUGH_VOTES);
  const few = pairs.filter((p) => !ranked.includes(p));
  // The demo's states are invented, so real places without senators do not belong beside them.
  const real = pairs.some((p) => p.state === 'WI');
  const known = new Set([...pairs.map((p) => p.state), ...NO_SENATORS]);
  const missing = real
    ? Object.keys(STATE_NAMES).filter((s) => !known.has(s) && !/^Z[V-Z]$/.test(s))
    : [];
  const split = ranked.filter((p) => new Set(p.senators.map((s) => s.party)).size > 1).length;
  return (
    <div className="mt-6" data-state-agreement={pairs.length}>
      <ol className="bands" aria-label="States by how often their senators agreed">
        {BANDS.map((n) => {
          const inBand = ranked.filter((p) => band(p.rate ?? 0) === n);
          return (
            <li key={n} className={inBand.length > 0 ? 'band' : 'band band-empty'}>
              <span className="band-label num">
                {n * 10} to {n * 10 + 10}%
              </span>
              <ul className="band-states">
                {inBand.map((p) => (
                  <StateTile key={p.state} state={p.state} note={formatShare(p.rate)} />
                ))}
              </ul>
            </li>
          );
        })}
        {few.length + missing.length > 0 && (
          <li className="band band-apart">
            <span className="band-label">Too few votes together yet</span>
            <ul className="band-states">
              {few.map((p) => (
                <StateTile
                  key={p.state}
                  state={p.state}
                  note={`${formatNumber(p.sharedVotes)}`}
                  spoken={`${p.sharedVotes} votes so far`}
                />
              ))}
              {missing.map((state) => (
                <StateTile key={state} state={state} note={null} />
              ))}
            </ul>
          </li>
        )}
        {real && (
          <li className="band">
            <span className="band-label">No senators</span>
            <ul className="band-states">
              {NO_SENATORS.map((state) => (
                <StateTile key={state} state={state} note={null} />
              ))}
            </ul>
          </li>
        )}
      </ol>
      {ranked.length > 0 && (
        <p className="mt-4 max-w-prose text-sm text-ink-2">
          In {formatNumber(split)} of these {formatNumber(ranked.length)} states the two senators
          belong to different parties, or one is an independent.
          {few.length > 0 &&
            ` Where the pair shares fewer than ${ENOUGH_VOTES} votes, the square shows that count instead.`}
        </p>
      )}
    </div>
  );
}

function StateTile({
  state,
  note,
  spoken,
}: {
  state: string;
  note: string | null;
  spoken?: string;
}) {
  const name = STATE_NAMES[state] ?? state;
  return (
    <li>
      <Link
        href={`/state/${state.toLowerCase()}`}
        className="state-tile"
        title={name}
        data-state={state}
      >
        <b>{state}</b>
        <span className="sr-only">{` ${name}${spoken || note ? ', ' : ''}${spoken ?? ''}`}</span>
        {note && <span className="num">{note}</span>}
        {note && !spoken ? <span className="sr-only"> the same way</span> : null}
      </Link>
    </li>
  );
}
