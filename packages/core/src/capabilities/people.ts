import {
  candidacy,
  type Db,
  office,
  person,
  personCard,
  personIdentifier,
  platformPosition,
  policyArea,
  rollcall,
  term,
  votePosition,
} from '@civic-ledger/db';
import { and, asc, desc, eq, inArray, lt, lte, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { defineCapability } from '../capability';
import { congressBasis, pickCongress } from '../congress';
import { notFound } from '../errors';
import {
  ChamberSchema,
  CongressSchema,
  CycleSchema,
  IsoDateSchema,
  MAX_CYCLE,
  PageSchema,
  PaginationInput,
  PartySchema,
  PolicyAreaRefSchema,
  ProvenanceSchema,
  ShareSchema,
  SlugSchema,
  StateCodeSchema,
} from '../schemas/common';
import { provenanceFields, withProvenance } from '../schemas/provenance';
import { matchNames, plainText } from '../search/names';
import { ContactSchema, contactsOf } from './contact';
import {
  countCards,
  findCard,
  MemberScopeSchema,
  PersonCardRowSchema,
  PersonSummarySchema,
  personSummaryColumns,
  scopeWhere,
  selectCards,
} from './person-card';
import { PortraitSchema, portraitFacts } from './portraits';

// people.search@1 ------------------------------------------------------------

export const PeopleSearchInput = z.strictObject({
  q: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe(
      'A name or part of one. Accents, common nicknames (Bernie, Chuck) and initials (AOC) work',
    ),
  scope: MemberScopeSchema.default('all').describe(
    'Default all: search finds former members too; each item says whether it is current',
  ),
  chamber: ChamberSchema.optional(),
  state: StateCodeSchema.optional(),
  party: PartySchema.optional(),
  ...PaginationInput,
});

export const PeopleSearchOutput = z.object({
  items: z.array(PersonSummarySchema),
  closeMatch: z
    .boolean()
    .describe('True when nobody matched `q` as typed and `items` are the nearest spellings'),
  ...PageSchema,
});

export const peopleSearch = defineCapability({
  name: 'people.search',
  version: 1,
  kind: 'read',
  audience: 'public',
  summary:
    'Find current and former members by name, chamber, state or party. Current members first, then the closest name.',
  input: PeopleSearchInput,
  output: PeopleSearchOutput,
  async handler({ db }, input) {
    const where = and(
      scopeWhere(input.scope),
      input.chamber ? eq(personCard.chamber, input.chamber) : undefined,
      input.state ? eq(personCard.state, input.state) : undefined,
      input.party ? eq(personCard.party, input.party) : undefined,
    );
    const { limit, offset } = input;
    if (input.q) return { ...(await namedLike(db, input.q, where, input)), limit, offset };
    const [items, total] = await Promise.all([
      db
        .select(personSummaryColumns)
        .from(personCard)
        .where(where)
        .orderBy(...BY_NAME)
        .limit(limit)
        .offset(offset),
      countCards(db, where),
    ]);
    return { items, closeMatch: false, total, limit, offset };
  },
});

const BY_NAME = [
  sql`${personSummaryColumns.isCurrent} desc`,
  asc(personCard.sortName),
  asc(personCard.personId),
];

/** Spelling and nicknames are judged in code, over every name the other filters leave. */
async function namedLike(
  db: Db,
  q: string,
  where: SQL | undefined,
  { limit, offset }: { limit: number; offset: number },
) {
  const names = await db
    .select({
      personId: personCard.personId,
      fullName: personCard.fullName,
      isCurrent: personSummaryColumns.isCurrent,
    })
    .from(personCard)
    .where(where)
    .orderBy(...BY_NAME);
  const { order, close } = matchNames(
    q,
    names.map((n) => ({ text: plainText(n.fullName), isCurrent: n.isCurrent })),
  );
  const ids = order.slice(offset, offset + limit).map((at) => names[at]?.personId ?? 0);
  const rows =
    ids.length === 0
      ? []
      : await db
          .select({ personId: personCard.personId, ...personSummaryColumns })
          .from(personCard)
          .where(inArray(personCard.personId, ids));
  const byId = new Map(rows.map(({ personId, ...row }) => [personId, row]));
  return {
    items: ids.flatMap((id) => byId.get(id) ?? []),
    closeMatch: close,
    total: order.length,
  };
}

// people.get@1 ---------------------------------------------------------------

const SeatSchema = z.object({
  chamber: ChamberSchema,
  state: StateCodeSchema,
  district: z.int().nullable(),
  party: PartySchema,
});

export const PeopleGetInput = z.strictObject({ slug: SlugSchema });

export const PeopleGetOutput = z.object({
  person: z.object({
    slug: SlugSchema,
    fullName: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    birthDate: IsoDateSchema.nullable(),
    provenance: ProvenanceSchema,
  }),
  card: PersonCardRowSchema,
  portrait: PortraitSchema.describe(
    'Official portrait facts and credit, or null when none is published; the image is people.portrait',
  ),
  contact: ContactSchema.nullable(),
  identifiers: z.array(z.object({ scheme: z.string(), value: z.string() })),
  terms: z.array(
    SeatSchema.extend({
      startDate: IsoDateSchema,
      endDate: IsoDateSchema.nullable(),
      provenance: ProvenanceSchema,
    }),
  ),
  candidacies: z.array(
    SeatSchema.extend({
      cycle: CycleSchema,
      outcome: z.enum(['won', 'lost', 'withdrew', 'pending']).nullable(),
      fecCandidateId: z.string().nullable(),
      provenance: ProvenanceSchema,
    }),
  ),
  platform: z.array(
    z.object({
      cycle: CycleSchema,
      policyArea: PolicyAreaRefSchema,
      stance: z.string(),
      sourceUrl: z.url(),
      provenance: ProvenanceSchema,
    }),
  ),
});

export const peopleGet = defineCapability({
  name: 'people.get',
  version: 1,
  kind: 'read',
  audience: 'public',
  summary:
    'Profile header: identity, contact details, current card, terms, campaigns and stated platform.',
  input: PeopleGetInput,
  output: PeopleGetOutput,
  async handler({ db }, { slug }) {
    const [row] = await db
      .select({
        id: person.id,
        slug: person.slug,
        fullName: person.fullName,
        firstName: person.firstName,
        lastName: person.lastName,
        birthDate: person.birthDate,
        ...provenanceFields(person),
      })
      .from(person)
      .where(eq(person.slug, slug))
      .limit(1);
    const card = await findCard(db, slug);
    if (!row || !card) throw notFound(`No person with slug "${slug}"`);

    const seat = {
      chamber: office.chamber,
      state: office.state,
      district: office.district,
    };
    const [identifiers, terms, candidacies, platform, portrait, contacts] = await Promise.all([
      db
        .select({ scheme: personIdentifier.scheme, value: personIdentifier.value })
        .from(personIdentifier)
        .where(eq(personIdentifier.personId, row.id))
        .orderBy(personIdentifier.scheme),
      db
        .select({
          ...seat,
          party: term.party,
          startDate: term.startDate,
          endDate: term.endDate,
          ...provenanceFields(term),
        })
        .from(term)
        .innerJoin(office, eq(office.id, term.officeId))
        .where(eq(term.personId, row.id))
        .orderBy(desc(term.startDate)),
      db
        .select({
          ...seat,
          party: candidacy.party,
          cycle: candidacy.cycle,
          outcome: candidacy.outcome,
          fecCandidateId: candidacy.fecCandidateId,
          ...provenanceFields(candidacy),
        })
        .from(candidacy)
        .innerJoin(office, eq(office.id, candidacy.officeId))
        // FEC bulk files carry typed election years such as 2106. One would fail the whole
        // profile against CycleSchema, so that filing is left off.
        .where(and(eq(candidacy.personId, row.id), lte(candidacy.cycle, MAX_CYCLE)))
        .orderBy(desc(candidacy.cycle)),
      db
        .select({
          cycle: platformPosition.cycle,
          policyAreaId: policyArea.id,
          policyAreaName: policyArea.name,
          stance: platformPosition.stance,
          sourceUrl: platformPosition.sourceUrl,
          ...provenanceFields(platformPosition),
        })
        .from(platformPosition)
        .innerJoin(policyArea, eq(policyArea.id, platformPosition.policyAreaId))
        .where(eq(platformPosition.personId, row.id))
        .orderBy(desc(platformPosition.cycle), asc(policyArea.name)),
      portraitFacts(db, row.id, row.slug),
      // Contact details are given only while a member serves, so a former one needs no query.
      card.row.isCurrent ? contactsOf(db, [slug]) : null,
    ]);

    const { id: _id, ...personFields } = row;
    return {
      person: withProvenance(personFields),
      card: card.row,
      portrait,
      contact: contacts?.get(slug) ?? null,
      identifiers,
      terms: terms.map(withProvenance),
      candidacies: candidacies.map(withProvenance),
      platform: platform.map(withProvenance).map(({ policyAreaId, policyAreaName, ...p }) => ({
        ...p,
        policyArea: { id: policyAreaId, name: policyAreaName },
      })),
    };
  },
});

// people.compare@1 -----------------------------------------------------------

export const PeopleCompareInput = z.strictObject({
  slugs: z
    .array(SlugSchema)
    .min(2)
    .max(4)
    .refine((slugs) => new Set(slugs).size === slugs.length, 'Slugs must be distinct'),
});

export const PeopleCompareOutput = z.object({
  people: z.array(PersonCardRowSchema).describe('In input order'),
  voteAgreement: z
    .array(
      z.object({
        a: SlugSchema,
        b: SlugSchema,
        congress: CongressSchema.nullable().describe(
          'The one Congress counted: the Congress the site summarises, else the nearest one both voted in; null when none',
        ),
        sharedVotes: z.int().describe('Rollcalls where both voted yea or nay'),
        agreed: z.int(),
        rate: ShareSchema.nullable(),
      }),
    )
    .describe('Pairwise agreement on recorded yea/nay votes in one Congress'),
});

export const peopleCompare = defineCapability({
  name: 'people.compare',
  version: 1,
  kind: 'read',
  audience: 'public',
  summary: 'Two to four people side by side, with pairwise yea/nay vote agreement.',
  input: PeopleCompareInput,
  output: PeopleCompareOutput,
  async handler({ db }, { slugs }) {
    const cards = await selectCards(db, { where: inArray(personCard.slug, slugs) });
    const missing = slugs.filter((slug) => !cards.some((c) => c.slug === slug));
    if (missing.length > 0) throw notFound(`No person with slug: ${missing.join(', ')}`);

    const ids = await personIdsBySlug(db, slugs);
    const [agreement, basis] = await Promise.all([
      pairwiseAgreement(db, [...ids.values()]),
      congressBasis(db),
    ]);
    const voteAgreement = slugs.flatMap((a, i) =>
      slugs.slice(i + 1).map((b) => {
        const [low, high] = [ids.get(a) ?? 0, ids.get(b) ?? 0].sort((x, y) => x - y);
        const byCongress = agreement.get(`${low}:${high}`);
        const congress = pickCongress([...(byCongress?.keys() ?? [])], basis.record);
        const pair = byCongress?.get(congress ?? 0) ?? { shared: 0, agreed: 0 };
        return {
          a,
          b,
          congress,
          sharedVotes: pair.shared,
          agreed: pair.agreed,
          rate: pair.shared > 0 ? pair.agreed / pair.shared : null,
        };
      }),
    );
    return {
      people: slugs.flatMap((slug) => cards.filter((c) => c.slug === slug)),
      voteAgreement,
    };
  },
});

async function personIdsBySlug(db: Db, slugs: string[]): Promise<Map<string, number>> {
  const rows = await db
    .select({ id: person.id, slug: person.slug })
    .from(person)
    .where(inArray(person.slug, slugs));
  return new Map(rows.map((r) => [r.slug, r.id]));
}

type Agreed = { shared: number; agreed: number };

/** Per pair (`lowId:highId`) and Congress; never one number across several Congresses. */
async function pairwiseAgreement(
  db: Db,
  personIds: number[],
): Promise<Map<string, Map<number, Agreed>>> {
  const a = alias(votePosition, 'a');
  const b = alias(votePosition, 'b');
  const recorded = ['yea', 'nay'] as const;
  const rows = await db
    .select({
      a: a.personId,
      b: b.personId,
      congress: rollcall.congress,
      shared: sql<number>`count(*)::int`,
      agreed: sql<number>`(count(*) filter (where ${a.position} = ${b.position}))::int`,
    })
    .from(a)
    .innerJoin(b, and(eq(a.rollcallId, b.rollcallId), lt(a.personId, b.personId)))
    .innerJoin(rollcall, eq(rollcall.id, a.rollcallId))
    .where(
      and(
        inArray(a.personId, personIds),
        inArray(b.personId, personIds),
        inArray(a.position, recorded),
        inArray(b.position, recorded),
      ),
    )
    .groupBy(a.personId, b.personId, rollcall.congress);
  const pairs = new Map<string, Map<number, Agreed>>();
  for (const { a: low, b: high, congress, shared, agreed } of rows) {
    const key = `${low}:${high}`;
    const pair = pairs.get(key) ?? new Map<number, Agreed>();
    pair.set(congress, { shared, agreed });
    pairs.set(key, pair);
  }
  return pairs;
}
