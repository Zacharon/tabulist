import { type Db, memberElect, office, person, personIdentifier, term } from '@civic-ledger/db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { compareSeatParties } from '../capabilities/chamber';
import { IsoDateSchema, PartySchema, ProvenanceSchema, SlugSchema } from '../schemas/common';
import { provenanceFields, withProvenance } from '../schemas/provenance';
import { seatKey } from './seat';

/** Voting seats in the House (2 U.S.C. 2a). Delegates are elected too but are not counted here. */
export const HOUSE_VOTING_SEATS = 435;

/** Places whose House member is a delegate or resident commissioner without a floor vote. */
const NON_VOTING = new Set(['AS', 'DC', 'GU', 'MP', 'PR', 'VI']);

export const WinnerSchema = z.object({
  fullName: z.string().describe('As the Clerk of the House prints it'),
  party: PartySchema,
  electedOn: IsoDateSchema.describe('Day of the election that decided the seat'),
  slug: SlugSchema.nullable().describe('Member record here; null = has never served'),
  alreadyInHouse: z
    .boolean()
    .describe(
      'Holds a House seat today, or held one on the last day before the new Congress once it has begun. Compared by Bioguide id, so a member who won a renumbered district still counts.',
    ),
});

export const HouseResultSchema = z.object({
  congress: z.int().describe('The Congress the winners were elected to'),
  publishedOn: IsoDateSchema.describe('Date printed on the list. It is unofficial until sworn in.'),
  sourceUrl: z.url().describe('The Clerk of the House list'),
  votingSeats: z.int().describe('Seats with a floor vote: 435'),
  winnersListed: z.int().min(0).describe('Voting seats with a winner on the list'),
  byParty: z
    .array(z.object({ party: PartySchema, seats: z.int().min(1) }))
    .describe(
      'Voting seats won, in the order of the seat chart: Democrat, Independent, Republican, then others by name',
    ),
  notInHouseNow: z
    .int()
    .min(0)
    .describe('Winners of voting seats who are not `alreadyInHouse` (some served before)'),
  provenance: ProvenanceSchema,
});

export type Winner = z.infer<typeof WinnerSchema>;
export type HouseResult = z.infer<typeof HouseResultSchema>;

/** The Congress that a November election in `cycle` fills: 2026 elects the 120th. */
export const congressElectedIn = (cycle: number) => (cycle - 1788) / 2 + 1;

/**
 * Winners of the House election in `cycle` by seat key, and the result for the whole House.
 * `result` is null when no list is loaded for that Congress: unknown, not "no winners".
 */
export async function loadHouseWinners(
  db: Db,
  cycle: number,
  today: string | undefined,
): Promise<{ winners: Map<string, Winner>; result: HouseResult | null }> {
  const congress = congressElectedIn(cycle);
  const rows = await db
    .select({
      state: memberElect.state,
      district: memberElect.district,
      fullName: memberElect.fullName,
      party: memberElect.party,
      electedOn: memberElect.electedOn,
      sourceUrl: memberElect.sourceUrl,
      publishedOn: memberElect.publishedOn,
      personId: personIdentifier.personId,
      slug: person.slug,
      ...provenanceFields(memberElect),
    })
    .from(memberElect)
    .leftJoin(
      personIdentifier,
      and(
        eq(personIdentifier.scheme, 'bioguide'),
        eq(personIdentifier.value, memberElect.bioguideId),
      ),
    )
    .leftJoin(person, eq(person.id, personIdentifier.personId))
    .where(eq(memberElect.congress, congress))
    // The first row is the one the result cites, so every database must agree on it.
    .orderBy(memberElect.state, memberElect.district);
  const first = rows[0];
  if (!first) return { winners: new Map(), result: null };

  const day = today === undefined ? sql`current_date` : sql`${today}::date`;
  const asOf = sql`least(${day}, ${`${cycle + 1}-01-03`}::date - 1)`;
  const ids = rows.flatMap((r) => (r.personId === null ? [] : [r.personId]));
  const serving = new Set(
    ids.length === 0
      ? []
      : (
          await db
            .selectDistinct({ personId: term.personId })
            .from(term)
            .innerJoin(office, eq(office.id, term.officeId))
            .where(
              and(
                inArray(term.personId, ids),
                eq(office.level, 'federal'),
                eq(office.chamber, 'house'),
                sql`${term.startDate} <= ${asOf}`,
                sql`(${term.endDate} is null or ${term.endDate} > ${asOf})`,
              ),
            )
        ).map((r) => r.personId),
  );

  const winners = new Map<string, Winner>();
  const parties = new Map<string, number>();
  let listed = 0;
  let notInHouseNow = 0;
  for (const r of rows) {
    const alreadyInHouse = r.personId !== null && serving.has(r.personId);
    winners.set(seatKey({ chamber: 'house', state: r.state, district: r.district }), {
      fullName: r.fullName,
      party: r.party,
      electedOn: r.electedOn,
      slug: r.slug,
      alreadyInHouse,
    });
    if (NON_VOTING.has(r.state)) continue;
    listed += 1;
    parties.set(r.party, (parties.get(r.party) ?? 0) + 1);
    if (!alreadyInHouse) notInHouseNow += 1;
  }
  return {
    winners,
    result: {
      congress,
      publishedOn: first.publishedOn,
      sourceUrl: first.sourceUrl,
      votingSeats: HOUSE_VOTING_SEATS,
      winnersListed: listed,
      byParty: [...parties]
        .map(([party, seats]) => ({ party, seats }))
        .sort((a, b) => compareSeatParties(a.party, b.party)),
      notInHouseNow,
      provenance: withProvenance(first).provenance,
    },
  };
}
