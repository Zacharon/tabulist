import { type Db, person, personCard, term } from '@civic-ledger/db';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { ProvenanceSchema } from '../schemas/common';
import { provenanceFields, withProvenance } from '../schemas/provenance';
import { isCurrentMember } from './person-card';

export const ContactSchema = z
  .object({
    phone: z.string().nullable().describe('Washington office, as 202-224-3121'),
    office: z.string().nullable().describe('Room and building in Washington'),
    website: z.url().nullable().describe("The member's own site on house.gov or senate.gov"),
    contactForm: z.url().nullable().describe('Null for most House members: use the website'),
    provenance: ProvenanceSchema,
  })
  .describe("How to reach a member's office; given only while they serve");
export type Contact = z.infer<typeof ContactSchema>;

/** By slug, for the members among `slugs` who serve now and have any detail on file. */
export async function contactsOf(db: Db, slugs: string[]): Promise<Map<string, Contact>> {
  if (slugs.length === 0) return new Map();
  const rows = await db
    .selectDistinctOn([person.id], {
      slug: person.slug,
      phone: term.phone,
      office: term.office,
      website: term.website,
      contactForm: term.contactForm,
      ...provenanceFields(term),
    })
    .from(person)
    .innerJoin(personCard, eq(personCard.personId, person.id))
    .innerJoin(term, eq(term.personId, person.id))
    .where(and(inArray(person.slug, slugs), isCurrentMember))
    .orderBy(person.id, desc(term.startDate), desc(term.id));
  return new Map(
    rows.flatMap(({ slug, ...row }) => {
      const { phone, office, website, contactForm, provenance } = withProvenance(row);
      return phone || office || website || contactForm
        ? [[slug, { phone, office, website, contactForm, provenance }]]
        : [];
    }),
  );
}
