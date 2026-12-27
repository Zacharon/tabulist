/**
 * Answers capabilities from the JSON the static build wrote, with no database. The API, MCP and
 * A2A adapters in this folder all call `answer`. Cloudflare's free plan allows about 10 ms of
 * CPU per request, so every answer reads one to four small files.
 * apps/web/test/static-connector.test.ts holds the answers to the real capabilities'.
 */
import type { CapabilityOutput } from '@civic-ledger/core';
import { CapabilityError, notFound } from '../../../../packages/core/src/errors';
import { measureWords } from '../../../../packages/core/src/search/measures';
import { matchNames } from '../../../../packages/core/src/search/names';
import { exploreTable } from '../explore';

/** `people/<slug>.json`: everyone in office, and former members with votes or money on file. */
export interface PersonFile {
  profile: CapabilityOutput<'people.get'>;
  glance: CapabilityOutput<'people.glance'>;
  /** By election cycle; the newest is `moneyCycle`. */
  money: Record<string, CapabilityOutput<'money.summary'>>;
  moneyCycle: string;
  attendance: CapabilityOutput<'votes.attendance'>;
  /** By Congress, for the ones `attendance` lists and does not cover itself. */
  otherAttendance: Record<string, CapabilityOutput<'votes.attendance'>>;
  scores: CapabilityOutput<'scores.list'>;
  promises: CapabilityOutput<'promises.list'>;
  /** One character per line of `votes.txt`, see POSITION_CODES; `-` = not eligible. */
  positions: string;
  /** Other member's slug: [roll calls where both voted yea or nay, times they agreed, Congress]. */
  agreement: Record<string, [number, number, number]>;
}

/** `votes-index.json`, describing `votes.txt` (one roll call per line, newest first). */
export interface VotesIndex {
  rollcalls: [congress: number, chamber: string][];
  /** Policy area id to line numbers. */
  areas: Record<string, number[]>;
  /** Line numbers of the votes on nominees. */
  nominations: number[];
}

export interface RacesFile {
  list: CapabilityOutput<'races.list'>;
  /** Member slug to the seats they are in. */
  people: Record<string, string[]>;
}

import { POSITION_CODES } from '../../../../packages/core/src/position-codes';

export { POSITION_CODES };

const POSITIONS = new Map(Object.entries(POSITION_CODES).map(([name, code]) => [code, name]));

/** Kinds with a file per state. Filing indexes and past elections are left to the site. */
export const LOCAL_KINDS = ['Officeholder', 'Candidate', 'Committee', 'Election'] as const;
export const COMMITTEE_SORTS = [
  'receipts',
  'disbursements',
  'cash',
  'toCommittees',
  'independent',
] as const;
export const LOCAL_SORTS = ['received', 'spent'] as const;
const LOCAL_PAGE = 25;

/** Former members without records share files, so they do not use up the file allowance. */
export function shardOf(slug: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++)
    hash = Math.imul(hash ^ slug.charCodeAt(i), 0x01000193) >>> 0;
  return ((hash ^ (hash >>> 16)) & 0xff).toString(16).padStart(2, '0');
}

export const normalize = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Reads a file under `/data/v1/`; null when there is none. */
export type Load = (path: string) => Promise<string | null>;

// biome-ignore lint/suspicious/noExplicitAny: inputs are validated against the catalog first.
type Input = any;

async function json<T>(load: Load, path: string): Promise<T> {
  const text = await load(path);
  if (text === null) throw new Error(`Missing ${path}`);
  return JSON.parse(text);
}

async function fullRecord(load: Load, slug: string): Promise<PersonFile | null> {
  const text = await load(`people/${slug}.json`);
  return text === null ? null : JSON.parse(text);
}

async function formerProfile(load: Load, slug: string): Promise<CapabilityOutput<'people.get'>> {
  const shard = await json<Record<string, CapabilityOutput<'people.get'>>>(
    load,
    `former/${shardOf(slug)}.json`,
  );
  const profile = Object.hasOwn(shard, slug) ? shard[slug] : undefined;
  if (!profile) throw notFound(`No person with slug "${slug}". Find slugs with people.search.`);
  return profile;
}

async function record(load: Load, slug: string): Promise<PersonFile> {
  const full = await fullRecord(load, slug);
  if (full) return full;
  const { person } = await formerProfile(load, slug);
  throw notFound(
    `${person.fullName} is a former member with no votes or money on file for the Congresses loaded. people.get has their biography and terms.`,
  );
}

/** A list file: a line of cells per row, a blank line, then each row's JSON on its own line. */
export function packList(rows: { cells: (string | null | undefined)[]; item: unknown }[]): string {
  const bodies = rows.map((row) => JSON.stringify(row.item));
  let at = 0;
  const index = rows.map(({ cells }, i) => {
    const line = [...cells.map((c) => (c ?? '').replace(/\s+/g, ' ')), at].join('\t');
    at += (bodies[i] as string).length + 1;
    return line;
  });
  return `${index.join('\n')}\n\n${bodies.join('\n')}\n`;
}

/** The two halves of a `packList` file: the index and the items it points into. */
function splitList(file: string | null): string[] {
  const at = file?.indexOf('\n\n') ?? -1;
  return file && at >= 0 ? [file.slice(0, at), file.slice(at + 2)] : [];
}

const escapeRegExp = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
const CELL = '[^\\t\\n]*';

/**
 * A page of the rows whose first cell holds every word, in one of its spellings if it has several,
 * and whose next cells have the given values.
 * One pattern runs over the index: splitting a file into lines takes several times the CPU.
 */
export function searchList(
  file: string | null,
  words: (string | string[])[],
  cells: (string | string[] | undefined)[],
  { offset, limit }: { offset: number; limit: number },
) {
  const text = file ?? '';
  const split = Math.max(0, text.indexOf('\n\n'));
  const index = text.slice(0, split);
  // A word inside another adds nothing, and the longest rules a row out soonest.
  const holds = words
    .map((word) => [word].flat())
    .sort(([a = ''], [b = '']) => b.length - a.length)
    .filter(
      (word, i, all) =>
        !all.slice(0, i).some((longer) => longer.every((l) => word.some((w) => l.includes(w)))),
    )
    .map((word) => `(?=${CELL}(?:${word.map(escapeRegExp).join('|')}))`)
    .join('');
  const rest = cells.map((want) =>
    want === undefined ? CELL : `(?:${[want].flat().map(escapeRegExp).join('|')})`,
  );
  const row = new RegExp(`^${holds}${[CELL, ...rest].join('\\t')}\\t(?=\\d+$)`, 'gm');
  const items = [];
  let total = 0;
  while (row.test(index)) {
    if (total >= offset && items.length < limit) {
      const start = split + 2 + Number.parseInt(index.slice(row.lastIndex, row.lastIndex + 12), 10);
      items.push(JSON.parse(text.slice(start, text.indexOf('\n', start))));
    }
    total++;
  }
  return { items, total };
}

async function searchPeople(load: Load, input: Input) {
  // In the capability's order: current first, then by name.
  const { q, scope, state, chamber, party, limit, offset } = input;
  const file = await load('people-index.txt');
  const cells = [scope === 'current' ? '1' : undefined, state, chamber, party];
  if (!q) return { ...searchList(file, [], cells, input), closeMatch: false, limit, offset };
  const [index = '', bodies = ''] = splitList(file);
  const people = index
    .split('\n')
    .map((line) => line.split('\t'))
    .filter((row) => cells.every((want, i) => want === undefined || row[i + 1] === want))
    .map((row) => ({ text: row[0] ?? '', isCurrent: row[1] === '1', at: Number(row.at(-1)) }));
  const { order, close } = matchNames(q, people);
  const items = order.slice(offset, offset + limit).map((i) => {
    const { at = 0 } = people[i] ?? {};
    return JSON.parse(bodies.slice(at, bodies.indexOf('\n', at)));
  });
  return { items, closeMatch: close, total: order.length, limit, offset };
}

/** `measures.txt`: every measure, its searchable words and its Congress. */
async function searchVotes(load: Load, input: Input) {
  const { q, congress, limit, offset } = input;
  const words = q ? measureWords(q) : [];
  if (q && words.length === 0) return { items: [], total: 0, limit, offset };
  const found = searchList(
    await load('measures.txt'),
    words,
    [congress === undefined ? undefined : String(congress)],
    input,
  );
  return { ...found, limit, offset };
}

/** One saved pair as `people.compare` states it; no entry means no shared vote. */
export function sharedOf(pair: PersonFile['agreement'][string] | undefined) {
  const [sharedVotes, agreed, congress] = pair ?? [0, 0, null];
  return { congress, sharedVotes, agreed, rate: sharedVotes > 0 ? agreed / sharedVotes : null };
}

async function compare(load: Load, slugs: string[]) {
  if (new Set(slugs).size !== slugs.length)
    throw new CapabilityError('invalid_input', 'Slugs must be distinct');
  const people = await Promise.all(
    slugs.map(async (slug) => {
      const full = await fullRecord(load, slug);
      return {
        card: (full?.profile ?? (await formerProfile(load, slug))).card,
        agreement: full?.agreement ?? {},
      };
    }),
  );
  return {
    people: people.map((p) => p.card),
    voteAgreement: slugs.flatMap((a, i) =>
      slugs.slice(i + 1).map((b) => {
        return { a, b, ...sharedOf(people[i]?.agreement[b]) };
      }),
    ),
  };
}

async function votes(load: Load, input: Input) {
  const [index, text, who] = await Promise.all([
    json<VotesIndex>(load, 'votes-index.json'),
    load('votes.txt'),
    input.slug ? record(load, input.slug) : null,
  ]);
  const rows = text ? text.split('\n') : [];
  // Positions are matched to roll calls by place alone, so files of two updates must never meet.
  const count = index.rollcalls.length;
  if (rows.length !== count || (who && who.positions.length !== count))
    throw new Error('The vote files are from different updates');
  const area = input.policyArea;
  if (area && !Object.hasOwn(index.areas, area))
    throw notFound(`No policy area "${area}". policy.areas lists them.`);
  const lines = area ? (index.areas[area] ?? []) : [...index.rollcalls.keys()];
  const nominations = new Set(index.nominations);
  const matches = lines.filter((line) => {
    const [congress, chamber] = index.rollcalls[line] ?? [];
    return (
      (input.nominations !== 'only' || nominations.has(line)) &&
      (input.nominations !== 'exclude' || !nominations.has(line)) &&
      (!input.congress || congress === input.congress) &&
      (!input.chamber || chamber === input.chamber) &&
      who?.positions[line] !== '-'
    );
  });
  return {
    person: who?.attendance.person ?? null,
    items: matches.slice(input.offset, input.offset + input.limit).map((line) => ({
      ...JSON.parse(rows[line] ?? ''),
      position: who ? (POSITIONS.get(who.positions[line] as 'y') ?? null) : null,
    })),
    total: matches.length,
    limit: input.limit,
    offset: input.offset,
  };
}

async function races(load: Load, input: Input) {
  const { list, people } = await json<RacesFile>(load, 'races.json');
  // Most members are in no race this cycle; a slug nobody has is an error.
  if (
    input.person &&
    !Object.hasOwn(people, input.person) &&
    !(await fullRecord(load, input.person))
  )
    await formerProfile(load, input.person);
  const mine = input.person ? new Set(people[input.person] ?? []) : null;
  const here = (seat: { chamber: string; state: string }) =>
    (!input.chamber || seat.chamber === input.chamber) &&
    (!input.state || seat.state === input.state);
  const items = list.items.filter((i) => here(i.seat) && (!mine || mine.has(i.seat.key)));
  const unplaced = mine ? [] : list.unplaced.filter(here);
  const sum = (pick: (item: (typeof items)[number]) => number) =>
    items.reduce((n, item) => n + pick(item), 0);
  const registrations = sum((i) => i.registrations);
  const withMoney = sum((i) => i.candidatesWithMoneyReports);
  return {
    ...list,
    items,
    unplaced,
    totals: {
      seats: items.length,
      seatsUp: items.filter((i) => i.seatUp).length,
      seatsWithoutRegistrations: items.filter((i) => i.registrations === 0).length,
      registrations,
      unplacedRegistrations: unplaced.reduce((n, u) => n + u.registrations, 0),
      activeCandidates: sum((i) => i.activeCandidates),
      candidatesWithMoneyReports: withMoney,
      candidatesWithoutMoneyReports: registrations - withMoney,
    },
  };
}

async function race(load: Load, { seat, sort }: Input) {
  const text = await load(`races/${seat}.json`);
  if (text === null)
    throw notFound(`No seat "${seat}". Keys look like "ca-12", "ak-al" or "tx-senate".`);
  const found: CapabilityOutput<'races.get'> = JSON.parse(text);
  if (sort === 'name') return found;
  // The saved order is by name, so equal amounts stay alphabetical.
  const receipts = (c: (typeof found.candidates)[number]) =>
    c.money ? c.money.totalReceiptsCents : Number.NEGATIVE_INFINITY;
  return {
    ...found,
    sort,
    candidates: found.candidates.toSorted((a, b) => {
      const [x, y] = [receipts(a), receipts(b)];
      return x === y ? 0 : y - x;
    }),
  };
}

/** Lists that sort by an amount have a file in that order, without the rows that lack it. */
const sorted = (name: string, sort?: string) => `${name}${sort ? `-${sort}` : ''}.txt`;

async function local(load: Load, input: Input) {
  const { state, kind, place, district, year, level, sort, offset } = input;
  const [text, about] = await Promise.all([
    load(sorted(`local/${state}-${kind}`, sort)),
    json<{ retrieved: string; portals: { state: string }[] }>(load, 'local.json'),
  ]);
  const { items, total } = searchList(
    text,
    normalize(input.q ?? '')
      .split(/\s+/)
      .filter(Boolean),
    [
      place && normalize(place),
      district || undefined,
      year,
      ['City', 'County'].includes(level) ? [level, 'City and county'] : level,
    ],
    { offset, limit: LOCAL_PAGE },
  );
  const end = offset + LOCAL_PAGE;
  return {
    filingPortals: about.portals.filter((p) => p.state === state),
    retrieved: about.retrieved,
    total,
    items,
    next: end < total ? end : null,
  };
}

async function committees(load: Load, input: Input) {
  const { q, state, sort, offset } = input;
  const [text, about] = await Promise.all([
    load(sorted('committees', sort === 'name' ? undefined : sort)),
    json<Record<string, unknown>>(load, 'committees.json'),
  ]);
  const { items, total } = searchList(
    text,
    q?.toUpperCase().split(/\s+/).filter(Boolean) ?? [],
    [state],
    { offset, limit: LOCAL_PAGE },
  );
  const end = offset + LOCAL_PAGE;
  return { ...about, total, next: end < total ? end : null, items };
}

/** Capability name to its answer. A capability missing here is not offered. */
const ANSWERS: Record<string, (load: Load, input: Input) => Promise<unknown>> = {
  'people.search': searchPeople,
  'people.get': async (load, { slug }) =>
    (await fullRecord(load, slug))?.profile ?? formerProfile(load, slug),
  'people.glance': async (load, { slug }) => (await record(load, slug)).glance,
  'people.compare': (load, { slugs }) => compare(load, slugs),
  'money.summary': async (load, { slug, cycle }) => {
    const { money, moneyCycle, profile } = await record(load, slug);
    const found = money[cycle ?? moneyCycle];
    if (found) return found;
    throw notFound(
      `No ${cycle} totals for ${profile.person.fullName}. On file: ${Object.keys(money).join(', ')}.`,
    );
  },
  'votes.list': votes,
  'votes.search': searchVotes,
  'votes.attendance': async (load, { slug, congress }) => {
    const { attendance, otherAttendance, profile } = await record(load, slug);
    if (congress === undefined || congress === attendance.congress) return attendance;
    const other = otherAttendance[String(congress)];
    if (other) return other;
    throw notFound(
      `No votes in Congress ${congress} for ${profile.person.fullName}. On file: ${attendance.congresses.map((c) => c.congress).join(', ')}.`,
    );
  },
  'scores.list': async (load, { slug }) => (await record(load, slug)).scores,
  'promises.list': async (load, { slug, status }) => {
    const { promises } = await record(load, slug);
    return status
      ? { ...promises, items: promises.items.filter((i) => i.status === status) }
      : promises;
  },
  'explore.table': async (load, input) => {
    if (input.filters?.district !== undefined && !input.filters.state)
      throw new CapabilityError('invalid_input', 'district needs state');
    const { rows, scorecardColumns } = await json<CapabilityOutput<'explore.table'>>(
      load,
      'members.json',
    );
    return exploreTable(rows, scorecardColumns, input);
  },
  'races.list': races,
  'races.get': race,
  'directory.list': local,
  'committees.list': committees,
  'policy.areas': (load) => json(load, 'policy-areas.json'),
  'chamber.composition': (load) => json(load, 'chamber.json'),
  'sources.status': (load) => json(load, 'sources.json'),
  'explainers.list': async (load, { id }) => {
    const all = await json<CapabilityOutput<'explainers.list'>>(load, 'explainers.json');
    if (id === undefined) return all;
    const items = all.items.filter((e) => e.id === id);
    if (items.length === 0) throw notFound(`No explainer "${id}"`);
    return { items };
  },
};

export const ANSWERED = Object.keys(ANSWERS);

export function answer(load: Load, name: string, input: unknown): Promise<unknown> {
  const run = Object.hasOwn(ANSWERS, name) ? ANSWERS[name] : undefined;
  if (!run) throw notFound(`Unknown capability "${name}"`);
  return run(load, input);
}
