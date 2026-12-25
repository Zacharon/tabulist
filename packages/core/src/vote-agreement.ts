import { pickCongress } from './congress';

export interface RecordedVote {
  slug: string;
  rollcallId: number;
  congress: number;
  position: string;
}

export interface PairAgreement {
  a: string;
  b: string;
  /** The one Congress counted, chosen as `people.compare` does. */
  congress: number;
  sharedVotes: number;
  agreed: number;
}

/** Present and not voting count as no vote, like having no entry. */
const YEA_NAY: Record<string, number> = { yea: 1, nay: 2 };

/**
 * The vote agreement `people.compare` reports, for every pair of members at once and without the
 * pairs that share no yea/nay vote. For the whole roster (about 200,000 pairs) this takes about
 * a second where the database takes over a minute. Pairs follow the order in which members first
 * appear in `votes`.
 */
export function agreementOfEveryPair(
  votes: readonly RecordedVote[],
  recordCongress: number | null,
): PairAgreement[] {
  // One column per roll call, kept apart by Congress.
  const columns = new Map<number, Map<number, number>>();
  for (const { congress, rollcallId } of votes) {
    const own = columns.get(congress) ?? new Map<number, number>();
    if (!own.has(rollcallId)) own.set(rollcallId, own.size);
    columns.set(congress, own);
  }
  const members = new Map<string, Map<number, Uint8Array>>();
  for (const { slug, congress, rollcallId, position } of votes) {
    const byCongress = members.get(slug) ?? new Map<number, Uint8Array>();
    members.set(slug, byCongress);
    const own = byCongress.get(congress) ?? new Uint8Array(columns.get(congress)?.size ?? 0);
    own[columns.get(congress)?.get(rollcallId) ?? 0] = YEA_NAY[position] ?? 0;
    byCongress.set(congress, own);
  }

  const everyone = [...members];
  return everyone.flatMap(([a, votesOfA], i) =>
    everyone.slice(i + 1).flatMap(([b, votesOfB]) => {
      const shared = sharedByCongress(votesOfA, votesOfB);
      const congress = pickCongress([...shared.keys()], recordCongress);
      const counts = congress === null ? undefined : shared.get(congress);
      return congress === null || !counts ? [] : [{ a, b, congress, ...counts }];
    }),
  );
}

/** Only the Congresses in which both voted yea or nay on the same roll call at least once. */
function sharedByCongress(one: Map<number, Uint8Array>, other: Map<number, Uint8Array>) {
  const found = new Map<number, { sharedVotes: number; agreed: number }>();
  for (const [congress, x] of one) {
    const y = other.get(congress);
    if (!y) continue;
    let sharedVotes = 0;
    let agreed = 0;
    for (let i = 0; i < x.length; i++) {
      if (!x[i] || !y[i]) continue;
      sharedVotes++;
      if (x[i] === y[i]) agreed++;
    }
    if (sharedVotes > 0) found.set(congress, { sharedVotes, agreed });
  }
  return found;
}
