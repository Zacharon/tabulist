import {
  bill,
  type Db,
  ingestRun,
  person,
  personCard,
  rollcall,
  rollcallBill,
  votePosition,
} from '@civic-ledger/db';
import { and, asc, desc, eq, inArray, max, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { defineCapability } from '../capability';
import { congressBasis, pickCongress, rosterDay } from '../congress';
import { CapabilityError, notFound } from '../errors';
import { voteTimeTerm } from '../frameworks/membership';
import { HOUSE_SEATS, SINGLE_SEAT_STATES } from '../races/placement';
import {
  ChamberSchema,
  CongressSchema,
  EmptyInputSchema,
  IsoDateSchema,
  PartySchema,
  PersonRefSchema,
  ProvenanceSchema,
  RollcallRefSchema,
  ShareSchema,
  SlugSchema,
  StateCodeSchema,
  VotePositionSchema,
} from '../schemas/common';
import { provenanceFields, withProvenance } from '../schemas/provenance';
import { NON_VOTING_JURISDICTIONS } from './chamber';
import { ContactSchema, contactsOf } from './contact';
import { isCurrentMember, PersonCardRowSchema, selectCards } from './person-card';

const RECORDED = ['yea', 'nay'] as const;

/** Title of the bill the outer roll call acted on, if any. */
const billTitleOf = sql<string | null>`(
                select ${bill.title} from ${rollcallBill}
                join ${bill} on ${bill.id} = ${rollcallBill.billId}
                where ${rollcallBill.rollcallId} = ${rollcall.id}
                order by ${bill.id} limit 1)`;

/** What "voted the same way" means, in one place, for every surface that states it. */
export const AGREEMENT_DEFINITION =
  'Counts every roll call where both members voted yes or no. Votes where either one was absent or voted "present" are left out. "Same way" means both voted yes or both voted no.';

/**
 * The chamber's own page for one roll call, or null when the official number is not on
 * file. Senate pages are numbered within a session, House pages within a calendar year.
 */
export function officialRollcallUrl(vote: {
  chamber: 'house' | 'senate';
  congress: number;
  session: number | null;
  clerkNumber: number | null;
  voteDate: string;
}): string | null {
  if (vote.clerkNumber === null) return null;
  if (vote.chamber === 'house')
    return `https://clerk.house.gov/Votes/${vote.voteDate.slice(0, 4)}${vote.clerkNumber}`;
  if (vote.session === null) return null;
  const folder = `vote${vote.congress}${vote.session}`;
  const number = String(vote.clerkNumber).padStart(5, '0');
  return `https://www.senate.gov/legislative/LIS/roll_call_votes/${folder}/vote_${vote.congress}_${vote.session}_${number}.htm`;
}

// states.get@1 ---------------------------------------------------------------

export const StatesGetInput = z.strictObject({ state: StateCodeSchema });

export const StatesGetOutput = z.object({
  state: StateCodeSchema,
  asOf: IsoDateSchema.describe('The day "currently serving" was evaluated'),
  hasSenators: z.boolean().describe('False for the District of Columbia and the territories'),
  atLarge: z.boolean().describe('One House member serves the whole state or territory'),
  houseSeats: z
    .int()
    .min(1)
    .describe('Seats in the House, filled or not; a non-voting delegate counts as one'),
  senators: z.array(PersonCardRowSchema).describe('Currently serving, by name'),
  representatives: z
    .array(PersonCardRowSchema)
    .describe('House members currently serving, by district; 0 is at large'),
  contacts: z.record(SlugSchema, ContactSchema).describe('By member slug'),
});

export const statesGet = defineCapability({
  name: 'states.get',
  version: 1,
  kind: 'read',
  audience: 'public',
  summary: 'Everyone who currently serves one state or territory in Congress.',
  input: StatesGetInput,
  output: StatesGetOutput,
  async handler({ db }, { state }) {
    const [cards, [day]] = await Promise.all([
      selectCards(db, {
        where: and(eq(personCard.state, state), isCurrentMember),
        orderBy: [asc(personCard.district), asc(personCard.sortName), asc(personCard.personId)],
      }),
      db.select({ today: sql<string>`${rosterDay}::text` }).from(sql`(select 1) as one`),
    ]);
    if (cards.length === 0) throw notFound(`No current member of Congress on file for ${state}`);
    const representatives = cards.filter((c) => c.chamber === 'house');
    // The demo's fictional states have no apportionment, so theirs is read off the roster.
    const highest = Math.max(1, ...representatives.map((c) => c.district ?? 0));
    const houseSeats = SINGLE_SEAT_STATES.has(state) ? 1 : (HOUSE_SEATS[state] ?? highest);
    return {
      state,
      asOf: day?.today ?? new Date().toISOString().slice(0, 10),
      hasSenators: !(NON_VOTING_JURISDICTIONS as readonly string[]).includes(state),
      atLarge:
        SINGLE_SEAT_STATES.has(state) ||
        (!(state in HOUSE_SEATS) && representatives.some((c) => c.district === 0)),
      houseSeats,
      senators: cards.filter((c) => c.chamber === 'senate'),
      representatives,
      contacts: Object.fromEntries(
        await contactsOf(
          db,
          cards.map((c) => c.slug),
        ),
      ),
    };
  },
});

// votes.shared@1 -------------------------------------------------------------

export const VotesSharedInput = z.strictObject({
  a: SlugSchema,
  b: SlugSchema,
  chamber: ChamberSchema.optional().describe('Only roll calls in this chamber'),
  congress: CongressSchema.optional().describe(
    'Default: the Congress the site summarises (100 roll calls in each chamber), else the nearest one both voted in',
  ),
});

export const VotesSharedOutput = z.object({
  a: PersonRefSchema,
  b: PersonRefSchema,
  congress: CongressSchema.nullable().describe('null when the two never voted on the same day'),
  sharedVotes: z.int().min(0).describe('Roll calls where both voted yea or nay'),
  agreed: z.int().min(0),
  rate: ShareSchema.nullable(),
  definition: z.string(),
  votes: z
    .array(
      z.object({
        rollcall: RollcallRefSchema,
        title: z.string().nullable().describe('The bill title, else the description on record'),
        same: z.boolean(),
        a: VotePositionSchema,
        b: VotePositionSchema,
        tally: z.object({ yea: z.int().nullable(), nay: z.int().nullable() }),
        officialUrl: z.url().nullable().describe("The chamber's own page for this roll call"),
        provenance: ProvenanceSchema,
      }),
    )
    .describe('Every counted roll call, oldest first'),
});

export const votesShared = defineCapability({
  name: 'votes.shared',
  version: 1,
  kind: 'read',
  audience: 'public',
  summary: 'Every roll call where two members both voted yes or no, and whether they agreed.',
  input: VotesSharedInput,
  output: VotesSharedOutput,
  async handler({ db }, input) {
    if (input.a === input.b)
      throw new CapabilityError('invalid_input', 'a and b must be two different members');
    const [first, second] = await Promise.all([refFor(db, input.a), refFor(db, input.b)]);
    const a = alias(votePosition, 'a');
    const b = alias(votePosition, 'b');
    const both = and(
      eq(a.personId, first.id),
      eq(b.personId, second.id),
      inArray(a.position, RECORDED),
      inArray(b.position, RECORDED),
      input.chamber ? eq(rollcall.chamber, input.chamber) : undefined,
    );
    const congress =
      input.congress ??
      pickCongress(
        (
          await db
            .selectDistinct({ congress: rollcall.congress })
            .from(a)
            .innerJoin(b, eq(a.rollcallId, b.rollcallId))
            .innerJoin(rollcall, eq(rollcall.id, a.rollcallId))
            .where(both)
        ).map((r) => r.congress),
        (await congressBasis(db)).record,
      );
    const rows =
      congress === null
        ? []
        : await db
            .select({
              congress: rollcall.congress,
              chamber: rollcall.chamber,
              number: rollcall.number,
              session: rollcall.session,
              clerkNumber: rollcall.clerkNumber,
              voteDate: rollcall.voteDate,
              question: rollcall.question,
              result: rollcall.result,
              description: rollcall.description,
              yea: rollcall.yeaCount,
              nay: rollcall.nayCount,
              a: a.position,
              b: b.position,
              billTitle: billTitleOf,
              ...provenanceFields(rollcall),
            })
            .from(a)
            .innerJoin(b, eq(a.rollcallId, b.rollcallId))
            .innerJoin(rollcall, eq(rollcall.id, a.rollcallId))
            .where(and(both, eq(rollcall.congress, congress)))
            .orderBy(asc(rollcall.voteDate), asc(rollcall.number), asc(rollcall.id));

    const votes = rows.map((row) => {
      const {
        description,
        billTitle,
        yea,
        nay,
        a: posA,
        b: posB,
        provenance,
        ...ref
      } = withProvenance(row);
      return {
        rollcall: ref,
        title: billTitle ?? description,
        same: posA === posB,
        a: posA,
        b: posB,
        tally: { yea, nay },
        officialUrl: officialRollcallUrl(ref),
        provenance,
      };
    });
    const agreed = votes.filter((v) => v.same).length;
    const { id: _a, ...refA } = first;
    const { id: _b, ...refB } = second;
    return {
      a: refA,
      b: refB,
      congress,
      sharedVotes: votes.length,
      agreed,
      rate: votes.length > 0 ? agreed / votes.length : null,
      definition: AGREEMENT_DEFINITION,
      votes,
    };
  },
});

// votes.record@1 -------------------------------------------------------------

/** What "most of their party" means, in one place, for every surface that states it. */
export const PARTY_LINE_DEFINITION =
  'Counts every roll call where the member voted yes or no and their party had a majority one way. "Most of their party" is the side more members of the same party in the same chamber took, using each member\u2019s party on the day of the vote. Ties within the party, and votes where the member was absent or voted "present", are left out.';

export const VotesRecordInput = z.strictObject({
  slug: SlugSchema,
  congress: CongressSchema.optional().describe(
    'Default: the Congress the site summarises (100 roll calls in each chamber), else the nearest one they voted in',
  ),
});

export const VotesRecordOutput = z.object({
  person: PersonRefSchema,
  congress: CongressSchema.nullable().describe('null when no vote is on file'),
  seated: CongressSchema.describe('The Congress whose members are now in office'),
  firstOnFile: CongressSchema.nullable().describe('The earliest Congress with a roll call on file'),
  chamber: ChamberSchema.nullable().describe("The chamber of the member's latest vote"),
  party: PartySchema.nullable().describe('Party on the day of the latest vote'),
  compared: z.int().min(0).describe('Yes or no votes where the party had a majority one way'),
  withParty: z.int().min(0),
  rate: ShareSchema.nullable().describe('withParty / compared'),
  definition: z.string(),
  votes: z
    .array(
      z.object({
        rollcall: RollcallRefSchema,
        title: z.string().nullable().describe('The bill title, else the description on record'),
        finalPassage: z
          .boolean()
          .describe('The roll call decided whether a bill or resolution passed'),
        position: VotePositionSchema,
        party: PartySchema.nullable(),
        partyTally: z.object({ yea: z.int(), nay: z.int() }).nullable(),
        same: z.boolean().nullable().describe('null when there is no party majority to compare'),
        tally: z.object({ yea: z.int().nullable(), nay: z.int().nullable() }),
        officialUrl: z.url().nullable().describe("The chamber's own page for this roll call"),
        provenance: ProvenanceSchema,
      }),
    )
    .describe('Every roll call where the member voted yes or no, oldest first'),
});

export const votesRecord = defineCapability({
  name: 'votes.record',
  version: 1,
  kind: 'read',
  audience: 'public',
  summary:
    'Every yes or no vote one member cast in a Congress, and whether most of their party agreed.',
  input: VotesRecordInput,
  output: VotesRecordOutput,
  async handler({ db }, input) {
    const { id: personId, ...who } = await refFor(db, input.slug);
    const cast = and(eq(votePosition.personId, personId), inArray(votePosition.position, RECORDED));
    const basis = await congressBasis(db);
    const congress =
      input.congress ??
      pickCongress(
        (
          await db
            .selectDistinct({ congress: rollcall.congress })
            .from(votePosition)
            .innerJoin(rollcall, eq(rollcall.id, votePosition.rollcallId))
            .where(cast)
        ).map((r) => r.congress),
        basis.record,
      );
    const [latest] =
      congress === null
        ? []
        : await db
            .select({ congress: rollcall.congress, chamber: rollcall.chamber })
            .from(votePosition)
            .innerJoin(rollcall, eq(rollcall.id, votePosition.rollcallId))
            .where(and(cast, eq(rollcall.congress, congress)))
            .orderBy(desc(rollcall.voteDate), desc(rollcall.id))
            .limit(1);
    const empty = {
      person: who,
      seated: basis.seated,
      firstOnFile: basis.first,
      definition: PARTY_LINE_DEFINITION,
    };
    if (!latest)
      return {
        ...empty,
        congress: null,
        chamber: null,
        party: null,
        compared: 0,
        withParty: 0,
        rate: null,
        votes: [],
      };
    const [rows, split] = await Promise.all([
      db
        .select({
          id: rollcall.id,
          congress: rollcall.congress,
          chamber: rollcall.chamber,
          number: rollcall.number,
          session: rollcall.session,
          clerkNumber: rollcall.clerkNumber,
          voteDate: rollcall.voteDate,
          question: rollcall.question,
          result: rollcall.result,
          description: rollcall.description,
          yea: rollcall.yeaCount,
          nay: rollcall.nayCount,
          position: votePosition.position,
          billTitle: billTitleOf,
          finalPassage: sql<boolean>`exists (
            select 1 from ${rollcallBill}
            where ${rollcallBill.rollcallId} = ${rollcall.id} and ${rollcallBill.isFinalPassage})`,
          ...provenanceFields(rollcall),
        })
        .from(votePosition)
        .innerJoin(rollcall, eq(rollcall.id, votePosition.rollcallId))
        .where(
          and(cast, eq(rollcall.congress, latest.congress), eq(rollcall.chamber, latest.chamber)),
        )
        .orderBy(asc(rollcall.voteDate), asc(rollcall.number), asc(rollcall.id)),
      partySplits(db, latest.congress, latest.chamber),
    ]);
    const votes = rows.map((row) => {
      const { id, description, billTitle, yea, nay, position, finalPassage, provenance, ...ref } =
        withProvenance(row);
      const party = split.partyOn.get(`${personId}|${ref.voteDate}`) ?? null;
      const partyTally = (party && split.tallies.get(`${id}|${party}`)) || null;
      const majority =
        !partyTally || partyTally.yea === partyTally.nay
          ? null
          : partyTally.yea > partyTally.nay
            ? 'yea'
            : 'nay';
      return {
        rollcall: ref,
        title: billTitle ?? description,
        finalPassage,
        position,
        party,
        partyTally,
        // A party of one always agrees with itself, so there is nothing to compare.
        same:
          majority === null || !partyTally || partyTally.yea + partyTally.nay < PARTY_MIN
            ? null
            : position === majority,
        tally: { yea, nay },
        officialUrl: officialRollcallUrl(ref),
        provenance,
      };
    });
    const compared = votes.filter((v) => v.same !== null).length;
    const withParty = votes.filter((v) => v.same).length;
    return {
      ...empty,
      congress: latest.congress,
      chamber: latest.chamber,
      party: votes.at(-1)?.party ?? null,
      compared,
      withParty,
      rate: compared > 0 ? withParty / compared : null,
      votes,
    };
  },
});

/** Fewer votes than this from one party is not "most of their party". */
const PARTY_MIN = 5;

interface PartySplits {
  /** `personId|voteDate` -> party that day. */
  partyOn: Map<string, string>;
  /** `rollcallId|party` -> that party's yes and no votes. */
  tallies: Map<string, { yea: number; nay: number }>;
}

/** Same for every member of a chamber, so it is worked out once per data load. */
const splitCache = new WeakMap<object, Map<string, Promise<PartySplits>>>();

async function partySplits(
  db: Db,
  congress: number,
  chamber: 'house' | 'senate',
): Promise<PartySplits> {
  // A load in progress can change votes until it finishes, so both ends are in the key.
  const [load] = await db
    .select({ latest: max(ingestRun.id), finished: max(ingestRun.finishedAt) })
    .from(ingestRun);
  const key = `${congress}.${chamber}.${load?.latest ?? 0}.${load?.finished?.getTime() ?? 0}`;
  const cached = splitCache.get(db) ?? new Map<string, Promise<PartySplits>>();
  splitCache.set(db, cached);
  const known = cached.get(key);
  if (known) return known;
  // Loads only move forward: an older entry can never be asked for again.
  for (const old of cached.keys())
    if (old.startsWith(`${congress}.${chamber}.`)) cached.delete(old);
  const pending = loadPartySplits(db, congress, chamber);
  cached.set(key, pending);
  pending.catch(() => cached.delete(key));
  return pending;
}

async function loadPartySplits(
  db: Db,
  congress: number,
  chamber: 'house' | 'senate',
): Promise<PartySplits> {
  const scope = and(eq(rollcall.congress, congress), eq(rollcall.chamber, chamber));
  // A member's party cannot change within a day, so it is resolved once per member and day.
  const day = db.$with('member_day').as(
    db
      .select({
        personId: votePosition.personId,
        rollcallId: sql<number>`min(${rollcall.id})`.as('day_rollcall_id'),
      })
      .from(votePosition)
      .innerJoin(rollcall, eq(rollcall.id, votePosition.rollcallId))
      .where(scope)
      .groupBy(votePosition.personId, rollcall.voteDate),
  );
  const vt = voteTimeTerm(db, day.personId);
  const [days, counts] = await Promise.all([
    db
      .with(day)
      .select({ personId: day.personId, voteDate: rollcall.voteDate, party: vt.party })
      .from(day)
      .innerJoin(rollcall, eq(rollcall.id, day.rollcallId))
      .innerJoinLateral(vt, sql`true`),
    db
      .select({
        rollcallId: rollcall.id,
        voteDate: rollcall.voteDate,
        yea: sql<
          number[]
        >`array_agg(${votePosition.personId}) filter (where ${votePosition.position} = 'yea')`,
        nay: sql<
          number[]
        >`array_agg(${votePosition.personId}) filter (where ${votePosition.position} = 'nay')`,
      })
      .from(votePosition)
      .innerJoin(rollcall, eq(rollcall.id, votePosition.rollcallId))
      .where(scope)
      .groupBy(rollcall.id),
  ]);
  const partyOn = new Map(days.map((d) => [`${d.personId}|${d.voteDate}`, d.party]));
  const tallies: PartySplits['tallies'] = new Map();
  for (const row of counts)
    for (const side of ['yea', 'nay'] as const)
      for (const voter of row[side] ?? []) {
        const party = partyOn.get(`${voter}|${row.voteDate}`);
        if (!party) continue;
        const key = `${row.rollcallId}|${party}`;
        const tally = tallies.get(key) ?? { yea: 0, nay: 0 };
        tally[side] += 1;
        tallies.set(key, tally);
      }
  return { partyOn, tallies };
}

// states.pairs@1 -------------------------------------------------------

export const StatesPairsOutput = z.object({
  congress: CongressSchema.nullable().describe(
    'The Congress the site summarises: the latest with 100 roll calls in each chamber',
  ),
  seated: CongressSchema.describe('The Congress whose members are now in office'),
  firstVote: IsoDateSchema.nullable(),
  lastVote: IsoDateSchema.nullable(),
  definition: z.string(),
  provenance: ProvenanceSchema.nullable().describe('Most recently loaded Senate roll call'),
  items: z
    .array(
      z.object({
        state: StateCodeSchema,
        senators: z
          .array(PersonRefSchema.extend({ party: PartySchema.nullable() }))
          .describe('Currently serving, by name'),
        sharedVotes: z.int().min(0).describe('0 when the state has fewer than two senators'),
        agreed: z.int().min(0),
        rate: ShareSchema.nullable(),
      }),
    )
    .describe('Alphabetical by state code'),
});

export const statesPairs = defineCapability({
  name: 'states.pairs',
  version: 1,
  kind: 'read',
  audience: 'public',
  summary: 'How often the two senators from each state voted the same way in one Congress.',
  input: EmptyInputSchema,
  output: StatesPairsOutput,
  async handler({ db }) {
    const [senators, basis] = await Promise.all([
      db
        .select({
          id: personCard.personId,
          slug: personCard.slug,
          fullName: personCard.fullName,
          party: personCard.party,
          state: personCard.state,
        })
        .from(personCard)
        .where(and(eq(personCard.chamber, 'senate'), isCurrentMember))
        .orderBy(asc(personCard.state), asc(personCard.sortName), asc(personCard.personId)),
      congressBasis(db),
    ]);
    const congress = basis.record;
    const inCongress = and(eq(rollcall.chamber, 'senate'), eq(rollcall.congress, congress ?? 0));

    const byState = new Map<string, typeof senators>();
    for (const s of senators) {
      if (s.state === null) continue;
      byState.set(s.state, [...(byState.get(s.state) ?? []), s]);
    }
    const a = alias(votePosition, 'a');
    const b = alias(votePosition, 'b');
    const cardA = alias(personCard, 'card_a');
    const cardB = alias(personCard, 'card_b');
    const ids = senators.map((s) => s.id);
    const [counts, [dates], [latest]] = await Promise.all([
      ids.length === 0
        ? []
        : db
            .select({
              state: cardA.state,
              shared: sql<number>`count(*)::int`,
              agreed: sql<number>`(count(*) filter (where ${a.position} = ${b.position}))::int`,
            })
            .from(a)
            .innerJoin(cardA, eq(cardA.personId, a.personId))
            .innerJoin(
              cardB,
              and(eq(cardB.state, cardA.state), sql`${cardA.personId} < ${cardB.personId}`),
            )
            .innerJoin(b, and(eq(b.rollcallId, a.rollcallId), eq(b.personId, cardB.personId)))
            .innerJoin(rollcall, eq(rollcall.id, a.rollcallId))
            .where(
              and(
                inCongress,
                inArray(a.personId, ids),
                inArray(b.personId, ids),
                inArray(a.position, RECORDED),
                inArray(b.position, RECORDED),
              ),
            )
            .groupBy(cardA.state),
      db
        .select({
          first: sql<string | null>`min(${rollcall.voteDate})::text`,
          last: sql<string | null>`max(${rollcall.voteDate})::text`,
        })
        .from(rollcall)
        .where(inCongress),
      db
        .select(provenanceFields(rollcall))
        .from(rollcall)
        .where(inCongress)
        .orderBy(sql`${rollcall.retrievedAt} desc`, sql`${rollcall.id} desc`)
        .limit(1),
    ]);
    const countFor = new Map(counts.map((c) => [c.state, c]));
    return {
      congress,
      seated: basis.seated,
      firstVote: dates?.first ?? null,
      lastVote: dates?.last ?? null,
      definition: AGREEMENT_DEFINITION,
      provenance: latest ? withProvenance(latest).provenance : null,
      items: [...byState].map(([state, members]) => {
        // Three on file is a hand-over day, not a pair: say nothing rather than guess.
        const pair = members.length === 2 ? countFor.get(state) : undefined;
        const shared = pair?.shared ?? 0;
        const agreed = pair?.agreed ?? 0;
        return {
          state,
          senators: members.map(({ slug, fullName, party }) => ({ slug, fullName, party })),
          sharedVotes: shared,
          agreed,
          rate: shared > 0 ? agreed / shared : null,
        };
      }),
    };
  },
});

async function refFor(db: Db, slug: string) {
  const [row] = await db
    .select({ id: person.id, slug: person.slug, fullName: person.fullName })
    .from(person)
    .where(eq(person.slug, slug))
    .limit(1);
  if (!row) throw notFound(`No person with slug "${slug}"`);
  return row;
}
