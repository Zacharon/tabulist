import {
  bill,
  type Db,
  person,
  personCard,
  rollcall,
  rollcallBill,
  votePosition,
} from '@civic-ledger/db';
import { and, asc, eq, inArray, max, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { defineCapability } from '../capability';
import { CapabilityError, notFound } from '../errors';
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
import { isCurrentMember, PersonCardRowSchema, selectCards } from './person-card';

const RECORDED = ['yea', 'nay'] as const;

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
      db.select({ today: sql<string>`current_date::text` }).from(sql`(select 1) as one`),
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
    };
  },
});

// votes.shared@1 -------------------------------------------------------------

export const VotesSharedInput = z.strictObject({
  a: SlugSchema,
  b: SlugSchema,
  chamber: ChamberSchema.optional().describe('Only roll calls in this chamber'),
  congress: CongressSchema.optional().describe('Default: the latest Congress both voted in'),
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
      (
        await db
          .select({ latest: max(rollcall.congress) })
          .from(a)
          .innerJoin(b, eq(a.rollcallId, b.rollcallId))
          .innerJoin(rollcall, eq(rollcall.id, a.rollcallId))
          .where(both)
      )[0]?.latest ??
      null;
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
              billTitle: sql<string | null>`(
                select ${bill.title} from ${rollcallBill}
                join ${bill} on ${bill.id} = ${rollcallBill.billId}
                where ${rollcallBill.rollcallId} = ${rollcall.id}
                order by ${bill.id} limit 1)`,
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

// states.pairs@1 -------------------------------------------------------

export const StatesPairsOutput = z.object({
  congress: CongressSchema.nullable().describe('Latest Congress with a Senate roll call on file'),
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
  summary: 'How often the two senators from each state voted the same way in the latest Congress.',
  input: EmptyInputSchema,
  output: StatesPairsOutput,
  async handler({ db }) {
    const [senators, [span]] = await Promise.all([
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
      db
        .select({ congress: max(rollcall.congress) })
        .from(rollcall)
        .where(eq(rollcall.chamber, 'senate')),
    ]);
    const congress = span?.congress ?? null;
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
