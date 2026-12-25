import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { CapabilityContext, CapabilityMemo } from '../src/capability';
import { dispatch } from '../src/dispatch';
import { useSeededDb } from './helpers';

const db = useSeededDb();

/** A memo that keeps everything, and says what it kept. */
function mapMemo() {
  const kept = new Map<string, Promise<unknown>>();
  const memo: CapabilityMemo = {
    run<T>(key: string, load: () => Promise<T>) {
      const hit = kept.get(key) ?? load();
      kept.set(key, hit);
      return hit as Promise<T>;
    },
  };
  return { kept, memo };
}

const LIST_INPUTS = [
  {},
  { chamber: 'house' },
  { chamber: 'senate' },
  { state: 'ZV' },
  { state: 'ZW', chamber: 'house' },
  { cycle: 2024 },
  { person: 'blair-brindlemoor' },
  { person: 'cornelius-oakhurst' },
  { person: 'avery-ashvale' },
  { person: 'blair-brindlemoor', chamber: 'house' },
] as const;

describe('race loads shared through ctx.memo', () => {
  let queries = 0;
  beforeAll(() => {
    const { client } = db.handle() as unknown as {
      client: { query: (...args: unknown[]) => Promise<unknown> };
    };
    const query = client.query.bind(client);
    vi.spyOn(client, 'query').mockImplementation((...args) => {
      queries += 1;
      return query(...args);
    });
  });
  const counted = async <T>(run: () => Promise<T>) => {
    const before = queries;
    const value = await run();
    return { value, queries: queries - before };
  };

  it('gives the same races.list and races.get answers as a context without a memo', async () => {
    const { memo } = mapMemo();
    const seats = (await dispatch('races.list', {}, db.ctx())).items.map((i) => i.seat.key);
    expect(seats.length).toBeGreaterThan(5);
    // Two days, one memo: who sits there depends on the day, so a key must name it.
    for (const today of [undefined, '2026-10-20', '2030-06-01']) {
      const plain: CapabilityContext = { ...db.ctx(), today };
      const shared: CapabilityContext = { ...plain, memo };
      // The second round reads what the first one kept, so a caller that changed it would show.
      for (const _round of [1, 2]) {
        for (const input of LIST_INPUTS) {
          expect(await dispatch('races.list', input, shared), JSON.stringify(input)).toEqual(
            await dispatch('races.list', input, plain),
          );
        }
        for (const seat of seats) {
          expect(await dispatch('races.get', { seat }, shared), seat).toEqual(
            await dispatch('races.get', { seat }, plain),
          );
        }
      }
    }
  });

  it('repeats only the queries about the member or seat asked for', async () => {
    const { memo, kept } = mapMemo();
    const shared = { ...db.ctx(), memo };
    const list = (person: string, ctx: CapabilityContext) =>
      counted(() => dispatch('races.list', { person }, ctx));
    const first = await list('blair-brindlemoor', shared);
    const keys = [...kept.keys()];
    const next = await list('cornelius-oakhurst', shared);
    const alone = await list('cornelius-oakhurst', db.ctx());
    // The member, their registrations and the counts for their states.
    expect(next.queries).toBe(3);
    expect(first.queries).toBeGreaterThan(next.queries);
    expect(alone.queries).toBeGreaterThan(first.queries);
    // A second member adds nothing to the memo, so its size does not grow with the members.
    expect([...kept.keys()]).toEqual(keys);
    expect(keys.every((key) => key.startsWith('races:'))).toBe(true);

    const get = (ctx: CapabilityContext) =>
      counted(() => dispatch('races.get', { seat: 'zv-1' }, ctx));
    await get(shared);
    expect((await get(shared)).queries).toBeLessThan((await get(db.ctx())).queries - 5);

    // Nor does it grow with the states and chambers asked for.
    const size = kept.size;
    for (const input of [{ state: 'ZV' }, { state: 'ZW', chamber: 'house' }, { chamber: 'senate' }])
      await dispatch('races.list', input as never, shared);
    expect(kept.size).toBe(size);
  });

  it('keeps nothing without a memo, so a live database is read every time', async () => {
    const runs = [];
    for (let i = 0; i < 2; i++) {
      runs.push(
        await counted(() => dispatch('races.list', { person: 'kai-lanternfield' }, db.ctx())),
      );
    }
    expect(runs[1]?.queries).toBe(runs[0]?.queries);
    expect(runs[1]?.queries).toBeGreaterThan(8);
  });
});
