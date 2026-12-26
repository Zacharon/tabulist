import { expect, it, vi } from 'vitest';
import { dispatch } from '../src/index';
import { useSeededDb } from './helpers';

const october = vi.hoisted(() => {
  // Other files in this worker can already have October in the period cache.
  // Start the reader cold before importing dispatch so the mock sees its first load.
  vi.resetModules();
  return { loads: 0 };
});
vi.mock('../src/payments/2026-10.json', async (original) => {
  october.loads++;
  return original();
});
const db = useSeededDb();

it('loads October only when a search goes past November', async () => {
  const list = (input: object) => dispatch('payments.list', input, db.ctx());
  for (const source of ['WA', 'NY', 'HI']) expect((await list({ source })).next).toBe(25);
  await list({ source: 'CO' });
  // November has fewer than 26 matches, but the reader asked for November only.
  await list({ source: 'WA', month: '2026-11', q: 'no such payment' });
  expect(october.loads).toBe(0);

  await list({ source: 'WA', q: 'no such payment' });
  expect(october.loads).toBe(1);
});
