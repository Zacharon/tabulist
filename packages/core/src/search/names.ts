/**
 * Matching a typed name to people, forgiving about accents, nicknames, initials and spelling.
 * No imports: the database, the static copy's records and the browser all rank with this code.
 */

/** Lower case, no accents or punctuation, single spaces: "Jesús G. “Chuy” García" → "jesus g chuy garcia". */
export const plainText = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\p{M}'’.]/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Given names people use for each other. A name may be in several lines (Pat, Ted, Alex). */
const NICKNAMES = `
alexander alex sandy|alexandria alexandra alex sandy|andrew andy drew|anthony tony
benjamin ben|bernard bernie|catherine katherine kathryn kate kathy cathy katie kay
charles chuck charlie|christine christina chris tina chrissy|christopher chris|daniel dan danny
david dave|deborah debra debbie deb|donald don donnie|douglas doug|edward ed eddie ted ned
elizabeth liz beth betsy betty|eugene gene|francis frank|franklin frank|frederick fred
gabriel gabe|gerald gerry jerry|gregory greg|jacob jake|jacqueline jackie
james jim jimmy jamie|jeffrey geoffrey jeff|jennifer jen jenny|jerome jerry|john jack johnny jon
jonathan jon|joseph joe joey|joshua josh|kenneth ken kenny|lawrence larry|leonard len
margaret maggie peggy meg|matthew matt|melissa missy|michael mike|nathaniel nathan nate
nicholas nick|patricia pat patty|patrick pat|peter pete|philip phillip phil|randall randy
raymond ray|rebecca becky|richard rick rich dick|robert bob bobby rob|ronald ron|samuel sam
stephen steven steve|susan sue suzanne|theodore ted teddy|thomas tom tommy|timothy tim
victoria vicky vicki|vincent vince|walter walt|william bill billy will|zachary zach zack
`
  .split(/[|\n]/)
  .filter(Boolean)
  .map((line) => line.split(' '));

const SAME_NAME = new Map<string, Set<string>>();
for (const names of NICKNAMES)
  for (const name of names)
    SAME_NAME.set(name, new Set([...(SAME_NAME.get(name) ?? []), ...names]));

const TITLES = new Set(
  'senator sen representative rep congressman congresswoman congressperson'.split(' '),
);

/** Edits (a letter added, dropped, changed or swapped with its neighbour) from `a` to `b`. */
function edits(a: string, b: string): number {
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const change = a[i - 1] === b[j - 1] ? 0 : 1;
      const swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
      row[j] = Math.min(
        (last[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (last[j - 1] as number) + change,
        swapped ? (before[j - 2] as number) + 1 : Number.POSITIVE_INFINITY,
      );
    }
    before = last;
    last = row;
  }
  return last[b.length] as number;
}

/** Short words are too easily another name, so they must be right. */
const allowedEdits = (word: string) => (word.length < 4 ? 0 : word.length < 8 ? 1 : 2);

/** How far one typed word is from the nearest word of a name: 0 is the word itself. */
function asTyped(word: string, name: string[]): number {
  if (name.includes(word)) return 0;
  const same = SAME_NAME.get(word);
  if (same && name.some((n) => same.has(n))) return 1;
  return word.length > 1 && name.some((n) => n.startsWith(word)) ? 2 : Number.POSITIVE_INFINITY;
}

function nearly(word: string, name: string[]): number {
  const exact = asTyped(word, name);
  if (exact !== Number.POSITIVE_INFINITY) return exact;
  const allowed = allowedEdits(word);
  let best = Number.POSITIVE_INFINITY;
  for (const n of name) {
    if (Math.abs(n.length - word.length) > allowed) continue;
    const distance = edits(word, n);
    if (distance <= allowed) best = Math.min(best, distance + 2);
  }
  return best;
}

const total = (words: string[], name: string[], cost: typeof nearly) => {
  let sum = 0;
  for (const word of words) {
    sum += cost(word, name);
    if (sum === Number.POSITIVE_INFINITY) break;
  }
  return sum;
};

export interface Named {
  /** `plainText` of the full name. */
  text: string;
  isCurrent: boolean;
}

export interface NameMatches {
  /** Positions in the list: people in office first, then the closest, then the list's order. */
  order: number[];
  /** Nothing matched what was typed; these are the nearest spellings. */
  close: boolean;
}

/** Everyone whose name fits what was typed. */
export function matchNames(typed: string, people: readonly Named[]): NameMatches {
  const query = plainText(typed);
  const all = query.split(' ').filter(Boolean);
  const named = all.filter((word) => !TITLES.has(word));
  const words = named.length > 0 ? named : all;
  if (words.length === 0) return { order: [], close: false };
  const phrase = words.join(' ');
  const initials = /^[a-z]{3,4}$/.test(phrase) ? phrase : null;

  const rank = (cost: (name: string[], text: string) => number) =>
    people
      .map(({ text, isCurrent }, at) => ({ at, isCurrent, cost: cost(text.split(' '), text) }))
      .filter((hit) => hit.cost !== Number.POSITIVE_INFINITY)
      .sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || a.cost - b.cost || a.at - b.at)
      .map((hit) => hit.at);

  const exact = rank((name, text) => {
    const cost = total(words, name, asTyped);
    if (cost !== Number.POSITIVE_INFINITY) return cost;
    if (initials && name.map((n) => n[0]).join('') === initials) return 1;
    return text.includes(phrase) ? 3 : cost;
  });
  if (exact.length > 0) return { order: exact, close: false };
  const close = rank((name) => total(words, name, nearly));
  return { order: close, close: close.length > 0 };
}
