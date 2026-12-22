/**
 * One mark per roll call, in date order, reading like text: a filled square where two members
 * voted the same way, a small dot where they did not. Shared by the page and the share card.
 */
export const MARK_COLUMNS = 50;
const PITCH = 10;

export interface MarkField {
  width: number;
  height: number;
  same: string;
  split: string;
}

export function markField(same: readonly boolean[], columns = MARK_COLUMNS): MarkField {
  const paths = { same: '', split: '' };
  same.forEach((agreed, i) => {
    const x = (i % columns) * PITCH;
    const y = Math.floor(i / columns) * PITCH;
    if (agreed) paths.same += `M${x} ${y}h8v8h-8z`;
    else paths.split += `M${x + 3} ${y + 3}h2v2h-2z`;
  });
  const rows = Math.max(1, Math.ceil(same.length / columns));
  return { width: columns * PITCH - 2, height: rows * PITCH - 2, ...paths };
}
