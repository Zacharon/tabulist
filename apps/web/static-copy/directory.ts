/**
 * `directory.list` from the saved files, for the views most visits open: the first page, one state
 * and kind, and officeholders everywhere. The full engine ships megabytes of records and sorts all
 * of them. apps/web/test/static-connector.test.ts holds these answers to the capability's.
 */
import type { CapabilityOutput } from '@civic-ledger/core';
import { answer, LOCAL_KINDS, LOCAL_SORTS, type Load } from './connector/lookup';

type Listing = CapabilityOutput<'directory.list'>;

/** `local.json`: the first page of all records, and which lists are saved under `local/`. */
export interface LocalFile
  extends Pick<Listing, 'retrieved' | 'total' | 'states' | 'filingCounts' | 'items' | 'next'> {
  portals: Listing['filingPortals'];
  files: string[];
}

const oneOf = (values: readonly string[]) => (v: unknown) => values.includes(v as string);
// The index keeps one space where a record has a tab or several, so such text is left out.
const text = (max: number) => (v: unknown) =>
  typeof v === 'string' && v.length <= max && !/[^\S ]| {2}|·/.test(v);

/** Never wider than the capability's input. What fails here goes to the engine, bad input too. */
const FIELDS: Record<string, (value: unknown) => boolean> = {
  q: (v) => typeof v === 'string' && v.length <= 100,
  place: (v) => text(150)(v) && v !== '' && v === (v as string).trim(),
  district: (v) => text(30)(v) && v === (v as string).trim(),
  kind: oneOf(LOCAL_KINDS),
  level: oneOf(['State', 'County', 'City', 'City and county', 'School board', 'Other']),
  state: (v) => typeof v === 'string' && /^[A-Z]{2}$/.test(v),
  year: oneOf(['2022', '2024', '2025', '2026']),
  sort: oneOf(LOCAL_SORTS),
  offset: (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 10_000_000,
};

/**
 * Whether a list that was saved is gone or arrived cut short, which is not "no records". In a whole
 * `packList` file the last record its index names is there, and ends the file.
 */
function lost(list: string | null, saved: boolean): boolean {
  if (list === null) return saved;
  const split = list.indexOf('\n\n');
  const last = Number(list.slice(list.lastIndexOf('\t', split) + 1, split));
  return split < 0 || list.indexOf('\n', split + 2 + last) !== list.length - 1;
}

/** The answer, or null when only the full engine can give it. A failed download throws. */
export async function savedDirectory(
  load: Load,
  input: Record<string, unknown>,
): Promise<Listing | null> {
  const given = Object.entries(input).filter(([, value]) => value !== undefined);
  if (!given.every(([key, value]) => Object.hasOwn(FIELDS, key) && FIELDS[key]?.(value)))
    return null;
  const { state, kind, sort, offset = 0 } = Object.fromEntries(given);
  const first = offset === 0 && given.every(([key]) => key === 'offset');
  if (!first && !(state ? kind : kind === 'Officeholder')) return null;

  // No state is every state. Both are asked for at once; `answer` reads them again from memory.
  const where = state ?? 'all';
  const name = `local/${where}-${kind}${sort ? `-${sort}` : ''}`;
  const [about, list] = await Promise.all([load('local.json'), first ? null : load(`${name}.txt`)]);
  if (about === null) return null;
  const { portals, files, ...page }: LocalFile = JSON.parse(about);
  // A copy the browser kept from before this file held the lists.
  if (!files) return null;
  if (first) return { ...page, filingPortals: portals };
  if (lost(list, files.includes(name))) return null;
  const found = (await answer(load, 'directory.list', { ...input, state: where, offset })) as Pick<
    Listing,
    'filingPortals' | 'retrieved' | 'total' | 'items' | 'next'
  >;
  return {
    ...found,
    filingPortals: state ? found.filingPortals : portals,
    filingCounts: page.filingCounts,
    states: page.states,
    // As in shims/directory-photos.ts: this site shows no state officeholder photos.
    items: found.items.map((item) => ({ ...item, photo: null })),
  };
}
