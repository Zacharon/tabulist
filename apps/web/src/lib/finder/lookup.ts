import { STATE_NAMES } from '../states';
import { districtId, placeHref, placeName, stateOfFips } from './places';

/**
 * Turning what someone typed into a House district, without a server of ours in between.
 * A ZIP code is looked up in a file the page downloads whole. A street address goes from the
 * browser to the U.S. Census Bureau's geocoder and nowhere else.
 */

export type Question =
  | { kind: 'state'; id: string }
  | { kind: 'zip'; zip: string }
  | { kind: 'address'; address: string }
  | { kind: 'name'; name: string }
  | { kind: 'help'; text: string };

export type Answer =
  | { kind: 'go'; href: string }
  | { kind: 'choices'; text: string; links: { href: string; label: string }[] }
  | { kind: 'help'; text: string };

export const EXAMPLE = '2 E Main St, Madison, WI';

/**
 * A bill, though it starts with a number: "21st Century…" and "9/11…" with no other number or
 * comma, which an address would have.
 */
const BILL = /^(?:\d+(?:st|nd|rd|th)\b|9\/11\b|\d+\()[^\d,]*$/i;

/**
 * "2026 appropriations" is a search, though it reads like a house number and a street. It stays an
 * address with another number, a comma, a compass letter, a street word or a state at the end.
 */
const YEAR = /^20\d\d [^\d,#]+$/;
const NOT_AFTER_A_YEAR =
  / (?:[nsew]{1,2}|broadway|calle|avenue|unit|apt|suite)\b| \S+ (?:.* )?(?:street|st|ave?|avenue|road|rd|boulevard|blvd|lane|ln|drive|dr|highway|hwy|parkway|pkwy|terrace|ter|court|ct|place|pl|plaza|way|circle|cir|square|sq|trail|trl|loop|alley|pike|row|run)\b/i;
const isYearSearch = (text: string) => {
  const words = text.toLowerCase().replace(/\.$/, '').split(' ');
  return (
    YEAR.test(text) &&
    !NOT_AFTER_A_YEAR.test(text) &&
    ![1, 2, 3].some((n) => STATES.has(words.slice(-n).join(' ')))
  );
};

const STATES = new Map(
  Object.entries(STATE_NAMES).flatMap(([code, name]) => [
    [code.toLowerCase(), code.toLowerCase()],
    [name.toLowerCase(), code.toLowerCase()],
  ]),
);

/** Decides what was typed. Nothing here leaves the device. */
export function readQuestion(typed: string): Question {
  const text = typed.replace(/\s+/g, ' ').trim();
  if (!text) return { kind: 'help', text: `Type your street address, such as ${EXAMPLE}.` };
  if (BILL.test(text) || isYearSearch(text)) return { kind: 'name', name: text };
  const state = STATES.get(text.toLowerCase().replace(/\.$/, ''));
  if (state) return { kind: 'state', id: state };
  if (/^(p\.? ?o\.?|post office) box\b/i.test(text))
    return {
      kind: 'help',
      text: 'A post office box does not say which district you live in. Type the street address of your home.',
    };
  const zip = /(?:^|[\s,])(\d{5})(?:-\d{4})?$/.exec(text)?.[1];
  // "Madison, WI 53703" has no street, so only its ZIP code can help.
  if (zip && !/\d/.test(text.replace(/\d{5}(-\d{4})?$/, ''))) return { kind: 'zip', zip };
  if (!/^\d/.test(text)) return { kind: 'name', name: text };
  if (/^[\d-]+$/.test(text))
    return { kind: 'help', text: 'A ZIP code has five digits. A street address works too.' };
  return { kind: 'address', address: text };
}

const placeLink = (id: string) => ({ href: placeHref(id), label: placeName(id) });
export const toPlace = (id: string): Answer => ({ kind: 'go', href: placeHref(id) });

/** The Congress in office on a day; each begins on January 3 of an odd year. */
export function congressOn(day: Date): number {
  const before = day.getMonth() === 0 && day.getDate() < 3;
  return Math.floor((day.getFullYear() - (before ? 1 : 0) - 1789) / 2) + 1;
}

/** `zip-districts.txt`: the Congress on the first line, then `wi-3 54601 54603 …` per line. */
export function districtsOfZip(file: string, zip: string, congress: number): string[] | null {
  const [stamp, ...lines] = file.split('\n');
  if (Number(stamp) !== congress) return null;
  return lines
    .filter((line) => line.includes(` ${zip}`))
    .map((line) => line.split(' ', 1)[0] ?? '');
}

export function answerZip(file: string, zip: string, congress: number): Answer {
  const ids = districtsOfZip(file, zip, congress);
  if (!ids)
    return {
      kind: 'help',
      text: 'House districts have changed since our ZIP code list was made. Type your street address instead.',
    };
  if (ids.length === 0)
    return {
      kind: 'help',
      text: `No district is listed for ZIP code ${zip}. It may be a post office box or a new code. Type your street address instead.`,
    };
  if (ids.length === 1) return toPlace(ids[0] as string);
  return {
    kind: 'choices',
    text: `ZIP code ${zip} is split between ${ids.length} House districts. Type your street address to find yours, or choose one.`,
    links: ids.map(placeLink),
  };
}

export const CENSUS_GEOCODER =
  'https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress';

/** The Census Bureau publishes each Congress's districts under its own "vintage" name. */
const VINTAGES: Record<number, string> = { 119: 'ACS2025_Current', 120: 'ACS2026_Current' };

const districtLayer = (congress: number) => `${congress}th Congressional Districts`;

/** The question for the Census Bureau, or null for a Congress whose districts it lacks. */
export function censusUrl(address: string, congress: number): string | null {
  const vintage = VINTAGES[congress];
  if (!vintage) return null;
  const url = new URL(CENSUS_GEOCODER);
  url.search = new URLSearchParams({
    address,
    benchmark: 'Public_AR_Current',
    vintage,
    layers: districtLayer(congress),
    format: 'jsonp',
  }).toString();
  return url.href;
}

interface CensusMatch {
  geographies?: Record<string, { GEOID?: unknown }[] | undefined>;
}

/** Reads the geocoder's answer. It is another site's data, so nothing in it is trusted. */
export function answerCensus(data: unknown, congress: number): Answer {
  const matches = (data as { result?: { addressMatches?: unknown } } | null)?.result
    ?.addressMatches;
  if (!Array.isArray(matches)) return UNREACHABLE;
  if (matches.length === 0)
    return {
      kind: 'help',
      text: 'The Census Bureau does not know that address. Check the house number and street, and add the city and state or the ZIP code. A ZIP code alone works too.',
    };
  const ids = new Set<string>();
  for (const match of matches as CensusMatch[]) {
    const geoid = match?.geographies?.[districtLayer(congress)]?.[0]?.GEOID;
    if (typeof geoid !== 'string' || !/^\d{4}$/.test(geoid)) continue;
    const state = stateOfFips(geoid.slice(0, 2));
    if (state) ids.add(districtId(state, Number(geoid.slice(2))));
  }
  const [only, ...more] = [...ids];
  if (!only)
    return {
      kind: 'help',
      text: 'The Census Bureau found that address but lists no House district for it. Try your ZIP code.',
    };
  if (more.length === 0) return toPlace(only);
  return {
    kind: 'choices',
    text: 'More than one place matches that address. Add the city and state or the ZIP code, or choose a district.',
    links: [only, ...more].map(placeLink),
  };
}

export const UNREACHABLE: Answer = {
  kind: 'help',
  text: 'The Census Bureau’s address service did not answer. Try again in a minute, or type your ZIP code, which is checked on this page.',
};
