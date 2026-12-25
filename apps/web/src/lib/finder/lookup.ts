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
  /** `home`: it says where someone lives, though not in a way that finds a district. */
  | { kind: 'help'; text: string; home?: true };

export type Answer =
  | { kind: 'go'; href: string }
  | { kind: 'choices'; text: string; links: { href: string; label: string }[] }
  | { kind: 'help'; text: string };

export const EXAMPLE = '2 E Main St, Madison, WI';

const STATES = new Map(
  Object.entries(STATE_NAMES).flatMap(([code, name]) => [
    [code.toLowerCase(), code.toLowerCase()],
    [name.toLowerCase(), code.toLowerCase()],
  ]),
);

/** Numbers of bills, laws, districts, dates and years: "H.R. 11244", "title 5", "June 3, 2025". */
const NOT_A_HOUSE = [
  /\b(?:h\.? ?r|s(?=[. ])|[hs]\.? ?(?:j\.? ?|con\.? ?)?res)\.? ?\d+\b/gi,
  /\b(?:titles?|sections?|chapter|part|division|law|proclamation|order(?: no)?|e\.?o|district|year|fy|of)\.? ?\d+(?:-\d+)?\b/gi,
  /\b(?:january|february|march|april|may|june|july|august|september|october|november|december) \d+(?:, \d{4})?\b/gi,
];

/** A bill that names a post office gives its street; that is a title, not someone's home. */
const BILL_TITLE = /\b(?:act|designate|postal service)\b/i;

const WORDS = "(?: [\\w./'’-]+)";
const STREET =
  '(?:street|st|avenue|ave|av|road|rd|boulevard|blvd|lane|ln|drive|dr|highway|hwy|parkway|pkwy|terrace|ter|turnpike|tpke)\\b';
/** These are also words in the titles of bills, so they need a plain number before them. */
const PLACE =
  '(?:court|ct|place|pl|plaza|way|circle|cir|square|sq|trail|trl|loop|alley|pike|row|broadway)\\b';
const HOME = [
  // A ZIP code, but not five digits of a longer number or of a record's ID.
  /(?:^|[^\da-z$])[a-z]*\d{5}(?:-?\d{4})?(?!\d)/i,
  /\b(?:p\.? ?o\.? ?)?box (?:no\.? ?|number )?#?\d|\bp\.? ?o\.? ?b(?:ox)?\.? ?#?\d/i,
  // "Apt 4", "Flat B, 12 Broadway"
  /^(?:apt|apartment|flat|unit|suite|ste|room|rm|floor|fl|lot|trailer|building|bldg)\b\.? ?(?:#? ?\d+[a-z]?\b|[a-z]\b.*\d)/i,
  /^(?:apt|unit|flat|ste)\d/i,
  // "Jo, 12 Main St", "One Main Street", and Wisconsin's "W123 N456 Main St"
  new RegExp(
    `(?:^|[^\\w-])(?:[nsew]?\\d+[a-z]?(?:[-/nsew]+\\d+)*|one|two|three|four|five|six|seven|eight|nine|ten)${WORDS}{1,4} ${STREET}`,
    'i',
  ),
  new RegExp(`(?:^|[^\\w-])\\d+[a-z]?${WORDS}{0,4} ${PLACE}`, 'i'),
  /\b[nsew]\d+ ?[nsew]\d+\b/i,
  // "Jo, 12 Fox Run"
  /, ?#?\d+[a-z]? [a-z]/i,
  /\b(?:calle|avenida|urb|urbanizaci[oó]n)\b.*\d/i,
  // A street, then a town: "Main St, Madison", but not "George Street, of Virginia"
  new RegExp(`\\w ${STREET}\\.?(?: [nsew]{1,2}\\b\\.?)?, ?(?!of\\b)\\w`, 'i'),
];

/** Whether text that starts with a letter still says where someone lives. */
function namesAHome(text: string): boolean {
  if (BILL_TITLE.test(text)) return false;
  const rest = NOT_A_HOUSE.reduce((left, numbers) => left.replace(numbers, ' '), text);
  if (HOME.some((pattern) => pattern.test(rest))) return true;
  // "Elm House 12, Madison, WI"
  const end = /(?:^|[\s,#])\d.*,(.*)$/.exec(rest)?.[1]?.trim().toLowerCase().replace(/\.$/, '');
  return end !== undefined && (STATES.has(end) || STATES.has(end.split(' ').at(-1) ?? ''));
}

/** Decides what was typed. Nothing here leaves the device. */
export function readQuestion(typed: string): Question {
  const text = typed.replace(/\s+/g, ' ').trim();
  if (!text) return { kind: 'help', text: `Type your street address, such as ${EXAMPLE}.` };
  const state = STATES.get(text.toLowerCase().replace(/\.$/, ''));
  if (state) return { kind: 'state', id: state };
  if (/^(p\.? ?o\.? ?|post office )box\b/i.test(text))
    return {
      kind: 'help',
      home: true,
      text: 'A post office box does not say which district you live in. Type the street address of your home.',
    };
  const zip = /(?:^|[\s,])(\d{5})(?:-\d{4})?$/.exec(text)?.[1];
  // "Madison, WI 53703" has no street, so only its ZIP code can help.
  if (zip && !/\d/.test(text.replace(/\d{5}(-\d{4})?$/, ''))) return { kind: 'zip', zip };
  if (!/^\d/.test(text) && !namesAHome(text)) return { kind: 'name', name: text };
  if (/^[\d-]+$/.test(text)) {
    const help = 'A ZIP code has five digits. A street address works too.';
    // "537031234" is a ZIP code too; "1234" may be a bill.
    return { kind: 'help', text: help, ...(/\d{5}/.test(text) && { home: true }) };
  }
  return { kind: 'address', address: text };
}

/** Text that must not be put in a page address or sent to this site; a ZIP code is answered apart. */
export const isHomeAddress = (question: Question) =>
  question.kind === 'address' || (question.kind === 'help' && question.home === true);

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
