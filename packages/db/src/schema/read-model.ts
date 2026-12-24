import {
  bigint,
  boolean,
  date,
  doublePrecision,
  integer,
  jsonb,
  pgMaterializedView,
  pgView,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { chamber } from './identity';

/** Why a missed-vote rate is given or withheld (`0012_congress_history.sql`). */
export const MISSED_RATE_STATUSES = ['rated', 'few', 'partial', 'none'] as const;

export interface TopIndustry {
  id: string;
  name: string;
  amountCents: number;
}

/**
 * One row per person: the Explore table's only source. Defined in hand-written
 * migrations (`0012_congress_history.sql` is the current definition);
 * `.existing()` keeps drizzle-kit from managing it. Shares and rates are fractions in
 * [0, 1]; null means "no data", never zero. `termStart`/`termEnd` are the latest term.
 */
export const personCard = pgMaterializedView('person_card', {
  personId: integer('person_id').notNull(),
  slug: text('slug').notNull(),
  fullName: text('full_name').notNull(),
  sortName: text('sort_name').notNull(),
  party: text('party'),
  state: text('state'),
  chamber: chamber('chamber'),
  district: integer('district'),
  termStart: date('term_start'),
  termEnd: date('term_end'),
  serviceStart: date('service_start'),
  /** Years actually served: union of term date ranges up to the refresh date. */
  tenureYears: doublePrecision('tenure_years'),
  ideologyCongress: integer('ideology_congress'),
  dwNominateDim1: doublePrecision('dw_nominate_dim1'),
  dwNominateDim2: doublePrecision('dw_nominate_dim2'),
  moneyCycle: integer('money_cycle'),
  totalReceiptsCents: bigint('total_receipts_cents', { mode: 'number' }),
  pacShare: doublePrecision('pac_share'),
  /** From the FEC candidate summary; its own period, ending `smallDollarAsOf`. */
  smallDollarShare: doublePrecision('small_dollar_share'),
  smallDollarAsOf: date('small_dollar_as_of'),
  topIndustries: jsonb('top_industries').$type<TopIndustry[]>().notNull(),
  industryCodingCoverage: doublePrecision('industry_coding_coverage'),
  outsideSupportCents: bigint('outside_support_cents', { mode: 'number' }),
  outsideOpposeCents: bigint('outside_oppose_cents', { mode: 'number' }),
  /** The Congress behind the vote figures; null when no vote is on file. */
  votesCongress: integer('votes_congress'),
  /** Roll calls held in the member's chamber while they served in that Congress. */
  votesHeld: integer('votes_held'),
  votesEligible: integer('votes_eligible'),
  votesMissed: integer('votes_missed'),
  missedRateStatus: text('missed_rate_status', { enum: MISSED_RATE_STATUSES }).notNull(),
  missedVoteRate: doublePrecision('missed_vote_rate'),
  promisesRated: integer('promises_rated'),
  promiseKeptRate: doublePrecision('promise_kept_rate'),
  refreshedAt: timestamp('refreshed_at', { withTimezone: true }).notNull(),
}).existing();

/**
 * The one Congress whose votes are summarised by default (one row; null when no roll call is
 * on file). `enough` is false when no Congress on file has 100 roll calls in each chamber.
 */
export const recordCongress = pgView('record_congress', {
  congress: integer('congress'),
  enough: boolean('enough').notNull(),
}).existing();

/** One row per member and Congress with a vote on file: the only definition of these counts. */
export const memberVoteRecord = pgView('member_vote_record', {
  personId: integer('person_id').notNull(),
  congress: integer('congress').notNull(),
  held: integer('held').notNull(),
  eligible: integer('eligible').notNull(),
  missed: integer('missed').notNull(),
  status: text('status', { enum: MISSED_RATE_STATUSES }).notNull(),
  missedRate: doublePrecision('missed_rate'),
}).existing();

/** Latest score per person and cleared publisher, normalized to [0, 1] for sorting. */
export const personCardScorecard = pgMaterializedView('person_card_scorecard', {
  personId: integer('person_id').notNull(),
  publisherId: text('publisher_id').notNull(),
  year: integer('year').notNull(),
  score: doublePrecision('score').notNull(),
  scaleMin: doublePrecision('scale_min').notNull(),
  scaleMax: doublePrecision('scale_max').notNull(),
  normalized: doublePrecision('normalized'),
}).existing();
