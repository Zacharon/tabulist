import { formatDate, formatNumber } from '@/lib/format';
import { markField } from '@/lib/vote-marks';

interface Props {
  /** Oldest first. `hit` draws the filled square the headline number counts. */
  marks: readonly { hit: boolean; date: string }[];
  hit: string;
  miss: string;
  /** "Senate" or "House", for the caption. */
  chamber: string;
  label: string;
}

export function VoteMarks({ marks, hit, miss, chamber, label }: Props) {
  const field = markField(marks.map((m) => m.hit));
  const hits = marks.filter((m) => m.hit).length;
  return (
    <figure className="vote-marks" data-vote-marks={`${hits}/${marks.length}`}>
      <svg viewBox={`0 0 ${field.width} ${field.height}`} role="img" aria-label={label}>
        <path className="mark-split" d={field.split} />
        <path className="mark-same" d={field.same} />
      </svg>
      <figcaption className="mt-3 text-sm text-ink-2">
        <span className="mark-key">
          <span>
            <i className="key-same" />
            {hit}: <b className="num">{formatNumber(hits)}</b>
          </span>
          <span>
            <i className="key-split" />
            {miss}: <b className="num">{formatNumber(marks.length - hits)}</b>
          </span>
        </span>
        <span className="mt-1 block text-ink-3">
          One mark for each {chamber} vote counted, from {formatDate(marks[0]?.date ?? null)} to{' '}
          {formatDate(marks.at(-1)?.date ?? null)}.
        </span>
      </figcaption>
    </figure>
  );
}
