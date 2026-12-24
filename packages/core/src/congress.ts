import { type Db, recordCongress, rollcall } from '@civic-ledger/db';
import { type SQL, sql } from 'drizzle-orm';

/**
 * A new Congress becomes the default once each chamber has held this many roll calls. At 100, one
 * vote moves a member's rate by one point at most; it is also the least two members must share
 * before a finding ranks them. The 119th reached it on 2025-04-10 and the 118th on 2023-04-27
 * (Voteview), so the site keeps showing the finished Congress for about four months.
 * The rule itself is the `record_congress` view (migration 0012).
 */
export const RECORD_CONGRESS_MIN_ROLLCALLS = 100;

/**
 * The Congress sitting on `date` (ISO): the 1st began 1789-01-03 and each lasts two years from
 * January 3 of an odd year. A term that begins 2027-01-03 belongs to the 120th, so its district
 * number is not on a 119th-Congress map.
 */
export function congressOfDate(date: string): number {
  const year = Number(date.slice(0, 4));
  const beforeJan3 = date.slice(5) < '01-03';
  const startYear = year % 2 === 1 ? (beforeJan3 ? year - 2 : year) : year - 1;
  return (startYear - 1789) / 2 + 1;
}

/** First calendar year of a Congress (the 1st Congress began in 1789; each lasts two years). */
export function congressStartYear(congress: number): number {
  return 1789 + 2 * (congress - 1);
}

/**
 * Around January 3 the source of terms can list the new members some hours or days late. Until
 * it does, and for at most `ROSTER_GRACE_DAYS`, "now" means the last day of the old Congress.
 * After that nobody is shown in office, and the snapshot build refuses to publish.
 */
export const ROSTER_GRACE_DAYS = 14;
/** All 435 House seats and a third of the Senate begin a term when a Congress opens. */
export const ROSTER_NEW_TERMS = 400;

/** The day "currently serving" is judged on: today, except during the hand-over above. */
export const rosterDay: SQL<string> = sql<string>`(
  select case
    when opening.today < opening.opened + ${sql.raw(String(ROSTER_GRACE_DAYS))}
      and (
        select count(*) from term
        where term.start_date >= opening.opened and term.start_date <= opening.today
      ) < ${sql.raw(String(ROSTER_NEW_TERMS))}
    then opening.opened - 1
    else opening.today
  end
  from (
    select current_date as today,
      make_date(
        extract(year from current_date - 2)::int
          - (extract(year from current_date - 2)::int + 1) % 2,
        1, 3
      ) as opened
  ) opening
)`;

/** Which Congress is which, for every capability that has to pick or name one. */
export interface CongressBasis {
  /** The Congress votes are summarised for by default; null when no roll call is on file. */
  record: number | null;
  /** The Congress whose members are in office on the roster day. */
  seated: number;
  /** The earliest Congress with a roll call on file. */
  first: number | null;
}

export async function congressBasis(db: Db): Promise<CongressBasis> {
  const [row] = await db
    .select({
      record: recordCongress.congress,
      day: sql<string>`${rosterDay}::text`,
      first: sql<number | null>`(select min(${rollcall.congress}) from ${rollcall})`,
    })
    .from(recordCongress);
  return {
    record: row?.record ?? null,
    seated: congressOfDate(row?.day ?? new Date().toISOString().slice(0, 10)),
    first: row?.first ?? null,
  };
}

/**
 * The default among the Congresses someone (or a pair) has votes in: the record Congress, else
 * their latest earlier one, else a later one that has just begun. The same order as `person_card`.
 */
export function pickCongress(on: readonly number[], record: number | null): number | null {
  const settled = on.filter((congress) => record === null || congress <= record);
  const from = settled.length > 0 ? settled : on;
  return from.length > 0 ? Math.max(...from) : null;
}
