import { readFileSync } from 'node:fs';
import { HOUSE_SEATS } from '@civic-ledger/core';
import { describe, expect, it } from 'vitest';
import {
  answerCensus,
  answerZip,
  CENSUS_GEOCODER,
  censusUrl,
  readQuestion,
} from '../src/lib/finder/lookup';
import { districtId, parsePlace, placeHref } from '../src/lib/finder/places';
import { STATE_NAMES } from '../src/lib/states';

const zipFile = readFileSync(new URL('../public/zip-districts.txt', import.meta.url), 'utf8');
const match = (geoid: unknown, congress = 119) => ({
  geographies: { [`${congress}th Congressional Districts`]: [{ GEOID: geoid }] },
});
const census = (...matches: unknown[]) => ({ result: { addressMatches: matches } });

describe('what was typed', () => {
  it('tells an address, a ZIP code and a state apart', () => {
    expect(readQuestion(' 2 E Main St,  Madison, WI ')).toEqual({
      kind: 'address',
      address: '2 E Main St, Madison, WI',
    });
    expect(readQuestion('2 E Main St, Madison, WI 53703').kind).toBe('address');
    for (const text of ['53703', '53703-1234', 'Madison, WI 53703'])
      expect(readQuestion(text)).toEqual({ kind: 'zip', zip: '53703' });
    for (const text of ['wi', 'Wisconsin', 'WISCONSIN'])
      expect(readQuestion(text)).toEqual({ kind: 'state', id: 'wi' });
  });

  it('says what to type instead, in place of sending something useless', () => {
    for (const text of ['', 'Main Street', '1234', 'PO Box 12, Madison, WI', 'P.O. Box 9'])
      expect(readQuestion(text).kind).toBe('help');
  });
});

describe('ZIP codes', () => {
  it('goes straight to a district, a whole state, or a choice when the code is split', () => {
    expect(answerZip(zipFile, '53703', 119)).toEqual({ kind: 'place', id: 'wi-2' });
    expect(answerZip(zipFile, '82001', 119)).toEqual({ kind: 'place', id: 'wy' });
    expect(answerZip(zipFile, '60614', 119)).toMatchObject({
      kind: 'choices',
      ids: ['il-5', 'il-7'],
    });
  });

  it('never guesses for an unknown code or another Congress', () => {
    expect(answerZip(zipFile, '00000', 119)).toMatchObject({ kind: 'help' });
    expect(answerZip(zipFile, '53703', 120)).toMatchObject({ kind: 'help' });
  });

  it('lists only districts that have a page, and every district there is', () => {
    const ids = zipFile
      .trim()
      .split('\n')
      .slice(1)
      .map((line) => line.split(' ', 1)[0] ?? '');
    const expected = Object.keys(STATE_NAMES).flatMap((state) => {
      const seats = HOUSE_SEATS[state] ?? 1;
      return seats === 1
        ? [state.toLowerCase()]
        : Array.from({ length: seats }, (_, i) => districtId(state, i + 1));
    });
    expect(ids.filter((id) => !expected.includes(id))).toEqual([]);
    // The Census ZIP code file has no rows for a few island territories.
    const missing = expected.filter((id) => !ids.includes(id));
    expect(missing.every((id) => !(id.toUpperCase().slice(0, 2) in HOUSE_SEATS))).toBe(true);
  });
});

describe('the Census Bureau’s answer', () => {
  it('reads a district, and an at-large seat under either of its numbers', () => {
    expect(answerCensus(census(match('5502')), 119)).toEqual({ kind: 'place', id: 'wi-2' });
    expect(answerCensus(census(match('5600')), 119)).toEqual({ kind: 'place', id: 'wy' });
    expect(answerCensus(census(match('1198')), 119)).toEqual({ kind: 'place', id: 'dc' });
  });

  it('asks when several places match, but not when they share a district', () => {
    expect(answerCensus(census(match('5502'), match('1705')), 119)).toMatchObject({
      kind: 'choices',
      ids: ['wi-2', 'il-5'],
    });
    expect(answerCensus(census(match('5502'), match('5502')), 119)).toMatchObject({ id: 'wi-2' });
  });

  it('gives plain help for no match, another Congress or a broken reply', () => {
    const replies = [census(), census(match('5502', 118)), census(match('99zz')), census(null)];
    for (const reply of [...replies, null, 'x', { errors: ['down'] }])
      expect(answerCensus(reply, 119).kind).toBe('help');
  });

  it('asks only the Census Bureau, about the sitting Congress', () => {
    const url = new URL(censusUrl('2 E Main St & Co #4, Madison, WI', 119) ?? '');
    expect(url.origin + url.pathname).toBe(CENSUS_GEOCODER);
    expect(url.searchParams.get('address')).toBe('2 E Main St & Co #4, Madison, WI');
    expect(url.searchParams.get('layers')).toBe('119th Congressional Districts');
    expect(censusUrl('2 E Main St', 125)).toBeNull();
  });
});

describe('the address stays private', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

  it('has no field name, so a form sent without its script carries nothing', () => {
    const form = read('../src/components/finder/address-finder.tsx');
    expect(form).not.toMatch(/\bname=/);
    expect(form).not.toMatch(/\baction=/);
  });

  it('is never stored, logged or put in this site’s own addresses', () => {
    const code = read('../src/lib/finder/mount.ts') + read('../src/lib/finder/lookup.ts');
    expect(code).not.toMatch(/localStorage|sessionStorage|document\.cookie|console\.|sendBeacon/);
    expect(code.match(/fetch\([^)]*\)/g)).toEqual(['fetch(ZIP_FILE)']);
    expect(code).toContain("setAttribute('sandbox', 'allow-scripts')");
  });
});

it('names places the way their pages are addressed', () => {
  expect(parsePlace('wi-3')).toEqual({ state: 'WI', district: 3 });
  expect(parsePlace('wy')).toEqual({ state: 'WY', district: null });
  for (const bad of ['WI-3', 'wi-0', 'wi-03', 'wi-100', '../x', ''])
    expect(parsePlace(bad)).toBeNull();
  expect(placeHref('wi-3')).toBe('/district/wi-3');
  expect(placeHref('wy')).toBe('/state/wy');
});
