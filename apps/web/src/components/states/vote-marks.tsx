import { formatDate, formatNumber } from '@/lib/format';
import { markField } from '@/lib/vote-marks';

interface Props {
  votes: readonly { same: boolean; rollcall: { voteDate: string } }[];
  label: string;
}

export function VoteMarks({ votes, label }: Props) {
  const field = markField(votes.map((v) => v.same));
  const agreed = votes.filter((v) => v.same).length;
  const first = votes[0]?.rollcall.voteDate ?? null;
  const last = votes.at(-1)?.rollcall.voteDate ?? null;
  return (
    <figure className="vote-marks" data-vote-marks={`${agreed}/${votes.length}`}>
      <svg viewBox={`0 0 ${field.width} ${field.height}`} role="img" aria-label={label}>
        <path className="mark-split" d={field.split} />
        <path className="mark-same" d={field.same} />
      </svg>
      <figcaption className="mt-3 text-sm text-ink-2">
        <span className="mark-key">
          <span>
            <i className="key-same" />
            Voted the same way: <b className="num">{formatNumber(agreed)}</b>
          </span>
          <span>
            <i className="key-split" />
            Voted differently: <b className="num">{formatNumber(votes.length - agreed)}</b>
          </span>
        </span>
        <span className="mt-1 block text-ink-3">
          One mark for each Senate vote, from {formatDate(first)} to {formatDate(last)}.
        </span>
      </figcaption>
    </figure>
  );
}
