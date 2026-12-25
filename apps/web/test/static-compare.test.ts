import { dispatch } from '@civic-ledger/core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { writeConnectorData } from '../../../scripts/static/connector-data';
import { read } from '../static-copy/shims/capabilities';
import { seededStack } from './stack';

const stack = seededStack();
/** The files the export saves, by address. */
const site = new Map<string, string>();
let everyone: { slug: string; isCurrent: boolean }[] = [];
let asked: string[] = [];

beforeAll(async () => {
  const { ctx } = stack();
  const input = { filters: { scope: 'all' as const }, sort: [{ column: 'sortName' }], limit: 100 };
  const { rows, scorecardColumns } = await dispatch('explore.table', input, ctx);
  everyone = rows;
  const current = rows.filter((r) => r.isCurrent);
  site.set('/_data/members-current.json', JSON.stringify({ rows: current, scorecardColumns }));
  await writeConnectorData({
    ctx,
    rows,
    scorecardColumns,
    write: (path, body) => void site.set(`/${path}`, body),
  });
  vi.stubGlobal('fetch', async (path: string) => {
    asked.push(path);
    const body = site.get(path);
    return new Response(body ?? 'not found', { status: body === undefined ? 404 : 200 });
  });
  return () => vi.unstubAllGlobals();
});
afterEach(() => {
  asked = [];
});

describe('static copy: Compare in the browser', () => {
  it('answers like the database for former members, without the list of everyone', async () => {
    const former = everyone.filter((r) => !r.isCurrent).map((r) => r.slug);
    const [serving = ''] = everyone.filter((r) => r.isCurrent).map((r) => r.slug);
    expect(former.length).toBeGreaterThan(0);
    for (const slug of former) {
      const { person } = await dispatch('people.get', { slug }, stack().ctx);
      expect(await read('people.get', { slug })).toEqual({ person: { fullName: person.fullName } });
      for (const slugs of [
        [slug, serving],
        [serving, slug],
      ])
        expect(await read('people.compare', { slugs })).toEqual(
          JSON.parse(JSON.stringify(await dispatch('people.compare', { slugs }, stack().ctx))),
        );
    }
    expect(asked).not.toContain('/_data/members.json');
  });

  it('names a slug nobody has the way the database does', async () => {
    const slugs = ['nobody-here', everyone[0]?.slug ?? ''];
    const expected = 'No person with slug: nobody-here';
    await expect(dispatch('people.compare', { slugs }, stack().ctx)).rejects.toThrow(expected);
    await expect(read('people.compare', { slugs })).rejects.toMatchObject({
      code: 'not_found',
      message: expected,
    });
  });
});
