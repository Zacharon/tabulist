/**
 * Answers capabilities from the JSON the static build wrote, with no database. The API, MCP and
 * A2A adapters in this folder all call `answer`. Cloudflare's free plan allows about 10 ms of
 * CPU per request, so every answer reads one to four small files.
 * apps/web/test/static-connector.test.ts holds the answers to the real capabilities'.
 */
import type { CapabilityOutput } from '@civic-ledger/core';
import { CapabilityError, notFound } from '../../../../packages/core/src/errors';
import { exploreTable } from '../explore';

/** `people/<slug>.json`: everyone in office, and former members with votes or money on file. */
export interface PersonFile {
  profile: CapabilityOutput<'people.get'>;
  glance: CapabilityOutput<'people.glance'>;
  /** By election cycle; the newest is `moneyCycle`. */
  money: Record<string, CapabilityOutput<'money.summary'>>;
  moneyCycle: string;
  attendance: CapabilityOutput<'votes.attendance'>;
  scores: CapabilityOutput<'scores.list'>;
  promises: CapabilityOutput<'promises.list'>;
  /** One character per line of `votes.txt`, see POSITION_CODES; `-` = not eligible. */
  positions: string;
  /** Other member's slug: [roll calls where both voted yea or nay, times they agreed]. */
  agreement: Record<string, [number, number]>;
}

/** `votes-index.json`, describing `votes.txt` (one roll call per line, newest first). */
export interface VotesIndex {
  rollcalls: [congress: number, chamber: string][];
  /** Policy area id to line numbers. */
  areas: Record<string, number[]>;
}

export interface RacesFile {
  list: CapabilityOutput<'races.list'>;
  /** Member slug to the seats they are in. */
  people: Record<string, string[]>;
}

export const POSITION_CODES = { yea: 'y', nay: 'n', present: 'p', not_voting: 'x' } as const;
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
    `${person.fullName} is a former member with no votes or money on file for this Congress. people.get has their biography and terms.`,
  );
}

async function searchPeople(load: Load, input: Input) {
  // One line per person, already in the capability's order: current first, then by name.
  const text = (await load('people-index.txt')) ?? '';
  const needle = input.q?.toLowerCase();
  const items = [];
  let total = 0;
  for (const line of text.split('\n')) {
    if (!line) continue;
    if (input.scope === 'current' && line[0] !== '1') break;
    const [, name = '', state, chamber, party, body = ''] = line.split('\t', 6);
    if (
      (needle && !name.includes(needle)) ||
      (input.state && state !== input.state) ||
      (input.chamber && chamber !== input.chamber) ||
      (input.party && party !== input.party)
    )
      continue;
    if (total >= input.offset && items.length < input.limit) items.push(JSON.parse(body));
    total++;
  }
  return { items, total, limit: input.limit, offset: input.offset };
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
        const [sharedVotes, agreed] = people[i]?.agreement[b] ?? [0, 0];
        return { a, b, sharedVotes, agreed, rate: sharedVotes > 0 ? agreed / sharedVotes : null };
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
  const area = input.policyArea;
  if (area && !Object.hasOwn(index.areas, area))
    throw notFound(`No policy area "${area}". policy.areas lists them.`);
  const lines = area ? (index.areas[area] ?? []) : [...index.rollcalls.keys()];
  const matches = lines.filter((line) => {
    const [congress, chamber] = index.rollcalls[line] ?? [];
    return (
      (!input.congress || congress === input.congress) &&
      (!input.chamber || chamber === input.chamber) &&
      who?.positions[line] !== '-'
    );
  });
  const rows = (text ?? '').split('\n');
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

async function local(load: Load, input: Input) {
  const [text, about] = await Promise.all([
    load(`local/${input.state}-${input.kind}.txt`),
    json<{ retrieved: string; portals: { state: string }[] }>(load, 'local.json'),
  ]);
  const words = normalize(input.q ?? '')
    .split(/\s+/)
    .filter(Boolean);
  const place = input.place && normalize(input.place);
  const rows = [];
  for (const line of (text ?? '').split('\n')) {
    const tab = line.indexOf('\t');
    if (tab < 0) continue;
    const search = line.slice(0, tab);
    // The words first: parsing is the expensive part.
    if (!words.every((w) => search.includes(w)) || (place && !search.includes(place))) continue;
    const row = JSON.parse(line.slice(tab + 1));
    if (
      (!place || normalize(row.place) === place) &&
      (!input.district || row.office.endsWith(` · District ${input.district}`)) &&
      (!input.year || row.year === input.year) &&
      (!input.sort || row[input.sort] != null) &&
      (!input.level ||
        input.level === row.level ||
        (row.level === 'City and county' && ['City', 'County'].includes(input.level)))
    )
      rows.push(row);
  }
  if (input.sort) rows.sort((a, b) => Number(b[input.sort]) - Number(a[input.sort]));
  const end = input.offset + LOCAL_PAGE;
  return {
    filingPortals: about.portals.filter((p) => p.state === input.state),
    retrieved: about.retrieved,
    total: rows.length,
    items: rows.slice(input.offset, end),
    next: end < rows.length ? end : null,
  };
}

async function committees(load: Load, input: Input) {
  const { q, state, sort, offset } = input;
  const words: string[] = q?.toUpperCase().split(/\s+/).filter(Boolean) ?? [];
  const about = await json<Record<string, unknown>>(load, 'committees.json');
  const text = (await load('committees.txt')) ?? '';
  const matches: [amount: number, line: string][] = [];
  const column = 3 + COMMITTEE_SORTS.indexOf(sort);
  for (const line of text.split('\n')) {
    if (!line || !words.every((w) => line.includes(w))) continue;
    const cells = line.split('\t', 8);
    const [id = '', where, name = ''] = cells;
    if (
      (state && where !== state) ||
      !words.every((w) => id.includes(w) || name.includes(w)) ||
      (sort !== 'name' && cells[column] === '')
    )
      continue;
    matches.push([sort === 'name' ? 0 : Number(cells[column]), line]);
  }
  if (sort !== 'name') matches.sort((a, b) => b[0] - a[0]);
  const end = offset + LOCAL_PAGE;
  return {
    ...about,
    total: matches.length,
    next: end < matches.length ? end : null,
    items: matches
      .slice(offset, end)
      .map(([, line]) => JSON.parse(line.slice(line.lastIndexOf('\t') + 1))),
  };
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
  'votes.attendance': async (load, { slug }) => (await record(load, slug)).attendance,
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
