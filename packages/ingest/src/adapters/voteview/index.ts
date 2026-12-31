import type { SourceAdapter } from '../../adapter';
import { loadVoteview } from './load';
import { parseVoteview, type VoteviewRecord, voteviewFiles } from './parse';

const BASE_URL = 'https://voteview.com/static/data/out';
export const rollcallsUrl = (congress: number) =>
  `${BASE_URL}/rollcalls/${voteviewFiles(congress).rollcalls}`;

function congressOf(scope: { kind: string; congress?: number }): number {
  if (scope.kind !== 'congress' || scope.congress === undefined) {
    throw new Error('voteview needs a congress scope');
  }
  return scope.congress;
}

/** Voteview: rollcalls, member positions and DW-NOMINATE for one congress (both chambers). */
export const voteviewAdapter: SourceAdapter<VoteviewRecord> = {
  source: {
    id: 'voteview',
    name: 'Voteview: Congressional Roll-Call Votes Database',
    url: 'https://voteview.com/',
    license:
      'No license stated; citation requested: Lewis, Poole, Rosenthal, Boche, Rudkin, Sonnet (2026), Voteview: Congressional Roll-Call Votes Database, https://voteview.com/',
    licenseUrl: null,
    description:
      'Every House and Senate rollcall, each member position, and DW-NOMINATE ideology estimates (academic, roll-call based).',
  },
  // @2: completeness checks, reconciliation of withdrawn assertions, provisional flag (F3).
  // @3: votes a chamber changed after the roll call (A128).
  version: 'voteview@3',
  dependsOn: ['congress-legislators'],
  scopes: ['congress'],
  // Rollcalls are never swept (BILLSTATUS links them); positions and scores of the congress
  // are, so the shrink guard judges their sweeps per congress (positions via their rollcall).
  shrinkDatasets: [
    { table: 'rollcall', loaded: 'rollcalls', scopeColumn: 'congress' },
    {
      table: 'vote_position',
      loaded: 'vote_positions',
      swept: 'stale_vote_positions_deleted',
      scopeVia: { column: 'rollcall_id', table: 'rollcall', scopeColumn: 'congress' },
    },
    {
      table: 'ideology_score',
      loaded: 'ideology_scores',
      swept: 'stale_ideology_scores_deleted',
      scopeColumn: 'congress',
    },
  ],
  async plan(scope) {
    const files = voteviewFiles(congressOf(scope));
    return {
      source: 'voteview',
      scope,
      requests: [
        { fileName: files.members, url: `${BASE_URL}/members/${files.members}` },
        {
          fileName: files.rollcalls,
          url: rollcallsUrl(congressOf(scope)),
          timeoutMs: 120_000,
        },
        { fileName: files.votes, url: `${BASE_URL}/votes/${files.votes}`, timeoutMs: 300_000 },
      ],
    };
  },
  parse: (snapshot, scope) => parseVoteview(snapshot, congressOf(scope)),
  load: loadVoteview,
};
