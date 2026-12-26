import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Member } from '../src/components/congress/types';
import {
  delegationOf,
  districtsOf,
  gapsIn,
  placeOfZip,
  readZip,
  restoreDelegation,
  seatName,
  statesOf,
} from '../src/lib/finder/delegation';
import {
  DELEGATION_KEY,
  forgetSaved,
  readSaved,
  writeSaved,
} from '../src/lib/finder/saved-delegation';

const member = (slug: string, state: string, district: number | null): Member => ({
  slug,
  name: slug.toUpperCase(),
  state,
  district,
  chamber: district === null ? 'senate' : 'house',
  positions: '',
});
const members = [
  member('wi-a', 'WI', null),
  member('wi-one', 'WI', 1),
  member('wi-three', 'WI', 3),
  member('wi-b', 'WI', null),
  member('wy-a', 'WY', null),
  member('wy-b', 'WY', null),
  member('wy-house', 'WY', 0),
  member('dc-house', 'DC', 0),
];
const slugs = (list: Member[]) => list.map((m) => m.slug);
const zipFile = readFileSync(new URL('../public/zip-districts.txt', import.meta.url), 'utf8');

describe('a place’s delegation', () => {
  it('is both senators, then the House member, including at-large seats', () => {
    expect(slugs(delegationOf(members, 'wi-3'))).toEqual(['wi-a', 'wi-b', 'wi-three']);
    expect(slugs(delegationOf(members, 'wy'))).toEqual(['wy-a', 'wy-b', 'wy-house']);
    expect(slugs(delegationOf(members, 'dc'))).toEqual(['dc-house']);
    const unnumbered = { ...member('ak-house', 'AK', 0), district: null };
    expect(slugs(delegationOf([unnumbered], 'ak'))).toEqual(['ak-house']);
  });

  it('never takes a neighbor or a malformed place', () => {
    for (const bad of ['wi-13', '../wi-3', '', 'WI-3'])
      expect(slugs(delegationOf(members, bad)).filter((s) => s !== 'wi-a' && s !== 'wi-b')).toEqual(
        [],
      );
  });

  it('says what is missing', () => {
    expect(gapsIn(delegationOf(members, 'wi-3'))).toEqual([]);
    expect(gapsIn(delegationOf(members, 'wi-2'))).toEqual([
      'No House member is included. The seat may be vacant or not on file.',
    ]);
    expect(gapsIn(delegationOf(members, 'dc'))).toEqual(['District of Columbia has no senators.']);
    expect(gapsIn([member('wi-one', 'WI', 1)])).toEqual([
      'Only 0 of 2 senators for Wisconsin are on file.',
    ]);
    expect(gapsIn([])).toEqual([]);
  });

  it('offers a vacant district between others, and none for an at-large state', () => {
    expect(districtsOf(members, 'WI')).toEqual([1, 2, 3]);
    expect(districtsOf(members, 'WY')).toEqual([]);
    expect(districtsOf(members, '')).toEqual([]);
    expect(statesOf(members).map((s) => s.code)).toEqual(['DC', 'WI', 'WY']);
    expect(members.slice(0, 2).map(seatName)).toEqual([
      'Senator, Wisconsin',
      'House, Wisconsin, District 1',
    ]);
  });
});

describe('a ZIP code', () => {
  it('must have five digits', () => {
    expect(readZip(' 53703 ')).toBe('53703');
    expect(readZip('53703-1234')).toBe('53703');
    for (const bad of ['', '5370', '537031', '5370a', '53703-12', '2 E Main St 53703'])
      expect(readZip(bad)).toBeNull();
  });

  it('finds a district or an at-large state, and leaves a split code to the reader', () => {
    expect(placeOfZip(zipFile, '53703', 119)).toEqual({ kind: 'place', id: 'wi-2' });
    expect(placeOfZip(zipFile, '82001', 119)).toEqual({ kind: 'place', id: 'wy' });
    expect(placeOfZip(zipFile, '60614', 119)).toMatchObject({
      kind: 'split',
      ids: ['il-5', 'il-7'],
    });
  });

  it('never guesses from an old, missing or empty list', () => {
    expect(placeOfZip(zipFile, '53703', 120)).toMatchObject({ kind: 'help' });
    expect(placeOfZip(zipFile, '00000', 119)).toMatchObject({ kind: 'help' });
    for (const file of [null, '', '<!doctype html>'])
      expect(placeOfZip(file, '53703', 119)).toMatchObject({ kind: 'help' });
  });
});

describe('the saved delegation', () => {
  afterEach(() => vi.unstubAllGlobals());

  function storage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    });
    return data;
  }

  it('keeps slugs only, and forgets them', () => {
    const data = storage();
    expect(readSaved()).toBeNull();
    expect(writeSaved(['wi-a', 'wi-three'])).toBe(true);
    expect([...data]).toEqual([[DELEGATION_KEY, '["wi-a","wi-three"]']]);
    expect(readSaved()).toEqual(['wi-a', 'wi-three']);
    expect(forgetSaved()).toBe(true);
    expect(data.size).toBe(0);
  });

  it('ignores damaged data and survives refused storage', () => {
    for (const bad of ['{', '{}', '[]', '[1]', '"wi-a"', JSON.stringify(Array(9).fill('a'))]) {
      storage({ [DELEGATION_KEY]: bad });
      expect(readSaved(), bad).toBeNull();
    }
    vi.stubGlobal(
      'localStorage',
      new Proxy(
        {},
        {
          get: () => {
            throw new Error('refused');
          },
        },
      ),
    );
    expect(readSaved()).toBeNull();
    expect(writeSaved(['wi-a'])).toBe(false);
    expect(forgetSaved()).toBe(false);
  });

  it('comes back, and says when it no longer matches the members on file', () => {
    const wi3 = ['wi-a', 'wi-b', 'wi-three'];
    expect(restoreDelegation(members, wi3)).toMatchObject({ changed: false });
    expect(slugs(restoreDelegation(members, wi3).members)).toEqual(wi3);
    expect(restoreDelegation(members, ['wi-a', 'wi-b'])).toMatchObject({ changed: false });
    expect(restoreDelegation(members, ['wi-a', 'gone', 'wi-three'])).toMatchObject({
      members: [{ slug: 'wi-a' }, { slug: 'wi-three' }],
      changed: true,
    });
    expect(restoreDelegation(members, ['gone'])).toEqual({ members: [], changed: true });
  });
});

describe('the ZIP code stays private', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

  it('has no field name, and only whole files are fetched', () => {
    const component = read('../src/components/congress/delegation.tsx');
    expect(component).not.toMatch(/\bname=|\baction=|localStorage|sessionStorage|console\./);
    expect(component.match(/fetch\w*\([^)]*\)/g)).toEqual(['fetchText(ZIP_FILE)']);
    expect(component.match(/writeSaved\([^)]*\)/g)).toEqual(['writeSaved(slugs)']);
  });
});
