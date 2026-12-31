import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CHANGED_VOTES } from '@civic-ledger/core';
import { describe, expect, it } from 'vitest';

interface State {
  names: [string, string];
  total: number;
  same: number;
  /** One letter for each record: Y both yes, N both no, A and B the first or second alone, - not shared. */
  votes: string;
}

const html = readFileSync(
  fileURLToPath(new URL('../public/senate/index.html', import.meta.url)),
  'utf8',
);
const { states, records } = JSON.parse(
  /<script[^>]*\bid="data"[^>]*>(.*?)<\/script>/s.exec(html)?.[1] ?? '{}',
) as { states: Record<string, State>; records: [string, number, string, string, string][] };

describe('the finished Senate comparison (public/senate)', () => {
  it('counts each state from its own votes', () => {
    expect(Object.keys(states)).toHaveLength(50);
    for (const [code, state] of Object.entries(states)) {
      expect(state.votes, code).toHaveLength(records.length);
      const shared = state.votes.replaceAll('-', '');
      expect([state.total, state.same], code).toEqual([
        shared.length,
        shared.replace(/[AB]/g, '').length,
      ]);
    }
  });

  it.each(CHANGED_VOTES.filter((v) => v.chamber === 'senate' && v.congress === 119))(
    'shows the vote $name changed',
    ({ session, clerkNumber, name, to }) => {
      const page = `vote_119_${session}_${String(clerkNumber).padStart(5, '0')}.htm`;
      const line = records.findIndex((record) => record[4].endsWith(page));
      const state = Object.values(states).find((s) => s.names.includes(name));
      const yes = state?.names[0] === name ? 'YA' : 'YB';
      expect(
        (to === 'yea' ? yes : yes === 'YA' ? 'NB' : 'NA').includes(state?.votes[line] ?? '?'),
      ).toBe(true);
    },
  );
});
