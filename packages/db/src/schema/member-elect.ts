import { date, integer, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { provenanceColumns, provenanceIndexes } from './provenance';

/**
 * Who won each House seat at the last general election, from the Clerk of the House's
 * unofficial member-elect list (data/curated/members_elect). Winners are not `person` rows:
 * a newcomer has no term until sworn in, so the row carries the Bioguide id and the name as
 * the Clerk prints it.
 */
export const memberElect = pgTable(
  'member_elect',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    /** The Congress they were elected to. */
    congress: integer('congress').notNull(),
    state: text('state').notNull(),
    /** 0 = at large, as in `office`. */
    district: integer('district').notNull(),
    bioguideId: text('bioguide_id').notNull(),
    fullName: text('full_name').notNull(),
    party: text('party').notNull(),
    electedOn: date('elected_on').notNull(),
    /** The list and the date printed on it. */
    sourceUrl: text('source_url').notNull(),
    publishedOn: date('published_on').notNull(),
    ...provenanceColumns(),
  },
  (t) => [
    unique('member_elect_natural_key').on(t.congress, t.state, t.district),
    ...provenanceIndexes('member_elect', t),
  ],
);
