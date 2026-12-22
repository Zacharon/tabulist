import { formatDate, rollCallNumber, safeHref, shortTitle } from '@/lib/format';
import type { SharedVotes } from '@/server/state-record';

type Vote = SharedVotes['votes'][number];
const SAID = { yea: 'yes', nay: 'no' } as Record<string, string>;

export function VoteLine({ vote, a, b }: { vote: Vote; a: string; b: string }) {
  const { rollcall } = vote;
  const title = shortTitle(vote.title ?? rollcall.question ?? 'Roll call', 130);
  const said = (position: string) => SAID[position] ?? position;
  const href = safeHref(vote.officialUrl);
  return (
    <li className="border-b border-rule py-3">
      <p className="font-medium">{title.text}</p>
      <p className="mt-1 text-sm text-ink-2">
        {vote.same
          ? `Both voted ${said(vote.a)}.`
          : `${a} voted ${said(vote.a)}, ${b} voted ${said(vote.b)}.`}{' '}
        {vote.title && rollcall.question ? `${rollcall.question}. ` : ''}
        {formatDate(rollcall.voteDate)}.{' '}
        {href ? (
          <a className="link" href={href} rel="noreferrer">
            Senate roll call {rollCallNumber(rollcall)}
          </a>
        ) : (
          `Senate roll call ${rollCallNumber(rollcall)}`
        )}
      </p>
    </li>
  );
}
