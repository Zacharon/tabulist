/**
 * Writes the records behind the static copy's API, MCP and A2A endpoints to `data/v1/`. Every
 * file is a real capability's output, so the same rules and provenance apply. The files are also
 * public downloads: static requests are free, so bulk readers should use them, not the API.
 */
import { person, rollcall, votePosition } from '@civic-ledger/db';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { SITE_URL } from '../../apps/web/src/lib/site';
import type { Operation } from '../../apps/web/static-copy/connector/catalog';
import {
  ANSWERED,
  COMMITTEE_SORTS,
  LOCAL_KINDS,
  LOCAL_SORTS,
  normalize,
  type PersonFile,
  POSITION_CODES,
  packList,
  type RacesFile,
  shardOf,
  type VotesIndex,
} from '../../apps/web/static-copy/connector/lookup';
import type { LocalFile } from '../../apps/web/static-copy/directory';
import {
  agreementOfEveryPair,
  type CapabilityContext,
  type CapabilityInput,
  type CapabilityName,
  type CapabilityOutput,
  congressBasis,
  dispatch,
  glanceOf,
  isNomination,
  PeopleGlanceOutput,
  registry,
} from '../../packages/core/src';
import { measureText } from '../../packages/core/src/search/measures';
import { plainText } from '../../packages/core/src/search/names';
import { membersCsv } from './members-csv';

type Schema = z.core.JSONSchema.JSONSchema;
type Properties = Record<string, Schema>;

const TITLES: Partial<Record<CapabilityName, string>> = {
  'people.search': 'Find members of Congress',
  'people.get': "Member's biography and terms",
  'people.glance': 'Member at a glance',
  'people.compare': 'Compare members',
  'money.summary': "Member's campaign money",
  'votes.list': 'Roll-call votes',
  'votes.search': 'Find bills and nominees by their votes',
  'votes.attendance': "Member's attendance",
  'scores.list': "Member's third-party scores",
  'promises.list': "Member's campaign promises",
  'explore.table': 'Rank and filter current members',
  'races.list': 'Races for Congress',
  'races.get': 'One race and its candidates',
  'directory.list': 'State and local officials and candidates',
  'committees.list': 'PACs and party committees',
  'policy.areas': 'Policy areas',
  'chamber.composition': 'House and Senate by party',
  'sources.status': 'Sources and freshness',
  'explainers.list': 'Plain-language explainers',
};

/** Where the live summary promises more than the saved records hold. */
const DESCRIPTIONS: Partial<Record<CapabilityName, string>> = {
  'explore.table':
    'Filter, sort and page through current members of Congress by state, party, money, votes and scores. Sort columns include totalReceiptsCents, pacShare, missedVoteRate and tenureYears.',
  'races.get':
    'One seat by key (ca-12, ak-al or tx-senate): who is registered to run, their money and outside spending. Registration does not mean a candidate is on the ballot.',
  'directory.list':
    'Search one state for state and local officeholders, candidates, campaign committees or election results. Candidate and committee filings are Washington only. Amounts are USD strings or unavailable.',
};

/** Smaller pages than the site's: 50 full rows is more than an agent can use at once. */
const pageOf = (size: number) => (p: Properties) => {
  p.limit = { ...p.limit, default: size };
};

/** Narrows the published input to what the saved records can answer. */
const NARROWED: Partial<Record<CapabilityName, (properties: Properties) => void>> = {
  'votes.list': pageOf(20),
  'votes.search': pageOf(20),
  'people.search': pageOf(20),
  'explore.table': (p) => {
    pageOf(10)(p);
    const filters = p.filters as Schema & { properties: Properties };
    delete filters.properties.scope;
    filters.required = [];
    filters.default = {};
  },
  'races.list': (p) => {
    delete p.cycle;
  },
  'races.get': (p) => {
    delete p.cycle;
  },
  'directory.list': (p) => {
    p.state = { ...p.state, description: 'Two-letter state code. Required.' };
    p.kind = { type: 'string', enum: [...LOCAL_KINDS], default: 'Officeholder' };
  },
};

export function catalog(names: string[]): Operation[] {
  return names.map((name) => {
    const key = name as CapabilityName;
    const capability = registry[key];
    const { $schema: _dialect, ...input } = z.toJSONSchema(capability.input, {
      io: 'input',
      unrepresentable: 'any',
    }) as Schema;
    NARROWED[key]?.((input.properties ?? {}) as Properties);
    if (key === 'directory.list') input.required = ['state'];
    return {
      name,
      tool: name.replaceAll('.', '_'),
      title: TITLES[key] ?? name,
      description: DESCRIPTIONS[key] ?? capability.summary,
      input,
    };
  });
}

/** Tabs and line breaks separate the fields of the `.txt` files. */
async function everyPage<T>(
  read: (offset: number) => Promise<{ items: T[]; total: number }>,
): Promise<T[]> {
  const items: T[] = [];
  for (;;) {
    const page = await read(items.length);
    items.push(...page.items);
    if (items.length >= page.total || page.items.length === 0) return items;
  }
}

export interface ConnectorData {
  ctx: CapabilityContext;
  /** `explore.table` for every member, ordered by `sortName`. */
  rows: CapabilityOutput<'explore.table'>['rows'];
  scorecardColumns: CapabilityOutput<'explore.table'>['scorecardColumns'];
  write: (path: string, body: string) => void;
  /** Stop after this many former members' biographies, for a quick local run. */
  formerLimit?: number;
}

/** Returns the operations the site can offer. */
export async function writeConnectorData(data: ConnectorData): Promise<Operation[]> {
  const { ctx, rows, scorecardColumns, formerLimit = Number.POSITIVE_INFINITY } = data;
  const write = (path: string, value: unknown) =>
    data.write(`data/v1/${path}`, typeof value === 'string' ? value : JSON.stringify(value));
  const read = <N extends CapabilityName>(name: N, input: CapabilityInput<N>) =>
    dispatch(name, input, ctx);
  /** A list in its usual order, and once per amount, largest first, without the rows that lack it. */
  const writeSorted = <K extends string>(
    name: string,
    rows: { item: { [key in K]?: string | null }; cells: (string | null | undefined)[] }[],
    sorts: readonly K[],
  ) => {
    write(`${name}.txt`, packList(rows));
    const files = [name];
    for (const sort of sorts) {
      const known = rows.filter((r) => r.item[sort] != null);
      if (known.length === 0) continue;
      known.sort((a, b) => Number(b.item[sort]) - Number(a.item[sort]));
      write(`${name}-${sort}.txt`, packList(known));
      files.push(`${name}-${sort}`);
    }
    return files;
  };

  // Votes: one line per roll call, then one character per roll call for each member.
  const items = await everyPage((offset) => read('votes.list', { limit: 100, offset }));
  write('votes.txt', items.map(({ position: _none, ...item }) => JSON.stringify(item)).join('\n'));
  const keyOf = (r: { congress: number; chamber: string; number: number }) =>
    `${r.congress} ${r.chamber} ${r.number}`;
  const lineOf = new Map(items.map((item, line) => [keyOf(item.rollcall), line]));
  const areas: VotesIndex['areas'] = {};
  const policy = await read('policy.areas', {});
  for (const { id } of policy.items) areas[id] = [];
  for (const [line, { policyArea }] of items.entries())
    if (policyArea) areas[policyArea.id]?.push(line);
  // `items` names one bill's area per roll call; an area counts the roll calls of all its bills.
  for (const { id, rollcallCount } of policy.items) {
    if (areas[id]?.length === rollcallCount) continue;
    const inArea = await everyPage((offset) =>
      read('votes.list', { policyArea: id, limit: 100, offset }),
    );
    areas[id] = inArea.map((item) => lineOf.get(keyOf(item.rollcall)) as number);
  }
  const nominations = await ctx.db
    .select({ congress: rollcall.congress, chamber: rollcall.chamber, number: rollcall.number })
    .from(rollcall)
    .where(isNomination);
  write('votes-index.json', {
    rollcalls: items.map((i) => [i.rollcall.congress, i.rollcall.chamber]),
    areas,
    nominations: nominations.map((row) => lineOf.get(keyOf(row)) as number).sort((a, b) => a - b),
  } satisfies VotesIndex);
  write('policy-areas.json', policy);
  const measures = await everyPage((offset) => read('votes.search', { limit: 100, offset }));
  write(
    'measures.txt',
    packList(measures.map((item) => ({ cells: [measureText(item), String(item.congress)], item }))),
  );

  // Read directly: votes.list pages one member at a time, over an hour for the whole roster.
  const positions = new Map<string, string[]>();
  const recorded = await ctx.db
    .select({
      slug: person.slug,
      rollcallId: votePosition.rollcallId,
      congress: rollcall.congress,
      chamber: rollcall.chamber,
      number: rollcall.number,
      position: votePosition.position,
    })
    .from(votePosition)
    .innerJoin(person, eq(person.id, votePosition.personId))
    .innerJoin(rollcall, eq(rollcall.id, votePosition.rollcallId));
  const noPositions = () => Array<string>(items.length).fill('-');
  for (const row of recorded) {
    const line = lineOf.get(keyOf(row));
    if (line === undefined) throw new Error(`Roll call ${keyOf(row)} is not in votes.list`);
    const own = positions.get(row.slug) ?? noPositions();
    own[line] = POSITION_CODES[row.position];
    positions.set(row.slug, own);
  }

  // Counted from the rows above: `people.compare` takes over a minute for every pair at once.
  const { record } = await congressBasis(ctx.db);
  const agreement = new Map<string, PersonFile['agreement']>();
  const addPair = (one: string, other: string, pair: PersonFile['agreement'][string]) => {
    const own = agreement.get(one) ?? {};
    own[other] = pair;
    agreement.set(one, own);
  };
  for (const { a, b, congress, sharedVotes, agreed } of agreementOfEveryPair(recorded, record)) {
    addPair(a, b, [sharedVotes, agreed, congress]);
    addPair(b, a, [sharedVotes, agreed, congress]);
  }

  // People: a file each when there is something to say, shared files for the rest.
  const serving: CapabilityOutput<'people.get'>[] = [];
  const shards = new Map<string, Record<string, CapabilityOutput<'people.get'>>>();
  for (let i = 0; i < 256; i++) shards.set(i.toString(16).padStart(2, '0'), {});
  let former = 0;
  let promises = 0;
  for (const { slug, isCurrent, moneyCycle } of rows) {
    if (!isCurrent && moneyCycle === null && !positions.has(slug)) {
      if (former++ >= formerLimit) continue;
      const shard = shards.get(shardOf(slug));
      if (shard) shard[slug] = await read('people.get', { slug });
      continue;
    }
    const newest = await read('money.summary', { slug });
    const money: PersonFile['money'] = { [String(newest.cycle)]: newest };
    for (const cycle of newest.availableCycles)
      money[cycle] ??= await read('money.summary', { slug, cycle });
    const attendance = await read('votes.attendance', { slug });
    const otherAttendance: PersonFile['otherAttendance'] = {};
    for (const { congress } of attendance.congresses)
      if (congress !== attendance.congress)
        otherAttendance[congress] = await read('votes.attendance', { slug, congress });
    const profile = await read('people.get', { slug });
    const scores = await read('scores.list', { slug });
    const promised = await read('promises.list', { slug });
    // Called directly: `people.glance` would read these four again for every member.
    const glance = await glanceOf(ctx, slug, {
      profile,
      money: newest,
      promises: promised,
      scores,
    });
    const file: PersonFile = {
      profile,
      glance: PeopleGlanceOutput.parse(glance),
      money,
      moneyCycle: String(newest.cycle),
      attendance,
      otherAttendance,
      scores,
      promises: promised,
      positions: (positions.get(slug) ?? noPositions()).join(''),
      agreement: agreement.get(slug) ?? {},
    };
    promises += file.promises.items.length;
    if (isCurrent) serving.push(file.profile);
    write(`people/${slug}.json`, file);
  }
  for (const [shard, people] of shards) write(`former/${shard}.json`, people);

  const index = await everyPage((offset) =>
    read('people.search', { scope: 'all', limit: 100, offset }),
  );
  write(
    'people-index.txt',
    packList(
      index.map((p) => ({
        cells: [plainText(p.fullName), p.isCurrent ? '1' : '0', p.state, p.chamber, p.party],
        item: p,
      })),
    ),
  );
  write('members.csv', membersCsv(serving, SITE_URL));
  write('members.json', { rows: rows.filter((r) => r.isCurrent), scorecardColumns });

  const list = await read('races.list', {});
  const seats: RacesFile['people'] = {};
  for (const { seat, seatUp } of list.items) {
    const race = await read('races.get', { seat: seat.key });
    write(`races/${seat.key}.json`, race);
    const inRace = new Set([
      ...race.candidates.flatMap((c) => (c.person ? [c.person.slug] : [])),
      ...(seatUp ? race.incumbents.map((i) => i.slug) : []),
    ]);
    for (const slug of inRace) {
      seats[slug] ??= [];
      seats[slug].push(seat.key);
    }
  }
  write('races.json', { list, people: seats } satisfies RacesFile);

  // State and local records: one file per state and kind, and all officeholders, whom the site's
  // own search starts with.
  const local = await read('directory.list', {});
  const lists: string[] = [];
  for (const state of [...local.states, undefined])
    for (const kind of state ? LOCAL_KINDS : (['Officeholder'] as const)) {
      const found = await everyPage((offset) => read('directory.list', { state, kind, offset }));
      if (found.length === 0) continue;
      const saved = found.map((row) => {
        const search = normalize(
          [
            row.name,
            row.place,
            row.office,
            row.county && `${row.county} County`,
            row.state,
            row.year,
            row.status,
            row.publisherId,
          ].join(' '),
        );
        // This site does not serve the saved photos, so point at the publisher's own. The list of
        // everyone is for the site's search, which shows none, and is a quarter smaller without.
        const photo = state && row.photo ? { ...row.photo, url: row.photo.sourceUrl } : null;
        const district = row.office.split(' · District ').slice(1).at(-1);
        return {
          cells: [search, normalize(row.place), district, row.year, row.level],
          item: { ...row, photo },
        };
      });
      lists.push(...writeSorted(`local/${state ?? 'all'}-${kind}`, saved, LOCAL_SORTS));
    }
  const { filingPortals: portals, items: firstPage, ...totals } = local;
  write('local.json', {
    ...totals,
    portals,
    items: firstPage.map((item) => ({ ...item, photo: null })),
    files: lists,
  } satisfies LocalFile);

  const { states, retrieved, cycle } = await read('committees.list', {});
  write('committees.json', { states, retrieved, cycle });
  const committees = await everyPage((offset) => read('committees.list', { offset }));
  writeSorted(
    'committees',
    committees.map((item) => ({
      cells: [`${item.id} ${item.name.toUpperCase()}`, item.state],
      item,
    })),
    COMMITTEE_SORTS,
  );

  write('chamber.json', await read('chamber.composition', {}));
  write('sources.json', await read('sources.status', {}));
  write('explainers.json', await read('explainers.list', {}));

  // An operation that can only answer "nothing on file" would waste an agent's time.
  const offered = catalog(ANSWERED.filter((name) => name !== 'promises.list' || promises > 0));
  write('catalog.json', offered);
  return offered;
}
