/**
 * Votes a chamber changed after the roll call that Voteview still lists as first cast.
 *
 * A senator who voted the wrong way may ask the Senate to change the vote, if that does not alter
 * the outcome. The Senate then corrects its own roll-call file. Voteview kept the first version of
 * these, in the position and in the totals, so checking it against itself finds nothing wrong.
 * `scripts/official-votes` compares the site with the chambers' own files and finds new ones
 * (docs/DECISIONS.md A128). It found none in the House.
 */
export interface ChangedVote {
  congress: number;
  chamber: 'house' | 'senate';
  session: number;
  /** The chamber's own number for the roll call. */
  clerkNumber: number;
  /** The day of the roll call. A number alone could come to mean another vote. */
  votedOn: string;
  bioguide: string;
  name: string;
  /** As first cast, which is what Voteview lists. */
  from: 'yea' | 'nay';
  /** As the chamber records it now. */
  to: 'yea' | 'nay';
  /** The chamber's totals now. Before the change, one vote was on the other side. */
  yea: number;
  nay: number;
  /** The day the chamber agreed to the change. */
  changedOn: string;
  /** The request and the consent in the Congressional Record. */
  recordUrl: string;
}

const senate119 = { congress: 119, chamber: 'senate', session: 1 } as const;
const record = (day: string, page: string) =>
  `https://www.govinfo.gov/content/pkg/CREC-${day}/html/CREC-${day}-pt1-${page}.htm`;

export const CHANGED_VOTES: readonly ChangedVote[] = [
  {
    ...senate119,
    clerkNumber: 26,
    votedOn: '2025-01-30',
    bioguide: 'P000145',
    name: 'Alex Padilla',
    from: 'nay',
    to: 'yea',
    yea: 80,
    nay: 17,
    changedOn: '2025-02-04',
    recordUrl: record('2025-02-04', 'PgS574'),
  },
  {
    ...senate119,
    clerkNumber: 89,
    votedOn: '2025-02-24',
    bioguide: 'B001267',
    name: 'Michael F. Bennet',
    from: 'yea',
    to: 'nay',
    yea: 54,
    nay: 43,
    changedOn: '2025-02-26',
    recordUrl: record('2025-02-26', 'PgS1383'),
  },
  {
    ...senate119,
    clerkNumber: 114,
    votedOn: '2025-03-11',
    bioguide: 'A000382',
    name: 'Angela D. Alsobrooks',
    from: 'yea',
    to: 'nay',
    yea: 76,
    nay: 20,
    changedOn: '2025-03-12',
    recordUrl: record('2025-03-12', 'PgS1686-2'),
  },
];

export function changedVotesOn(rollcall: {
  congress: number;
  chamber: 'house' | 'senate';
  session: number | null;
  clerkNumber: number | null;
  voteDate: string;
}): ChangedVote[] {
  return CHANGED_VOTES.filter(
    (v) =>
      v.congress === rollcall.congress &&
      v.chamber === rollcall.chamber &&
      v.session === rollcall.session &&
      v.clerkNumber === rollcall.clerkNumber &&
      v.votedOn === rollcall.voteDate,
  );
}
