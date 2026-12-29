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

/** Numbers of bills, laws, votes, districts, dates and years: "H.R. 11244", "June 3, 2025". */
const NOT_A_HOUSE = [
  /\b(?:h\.? ?r|[hs]\.? ?(?:j\.? ?|con\.? ?)?res|(?:house|senate) bill|roll call|vote)\.? ?\d+\b/gi,
  /\b(?:titles?|sections?|chapter|part|division|law|pub\. ?l|p\.l|proclamation|order(?: no)?|e\.?o|district|year|fy)\.? ?\d+(?:-\d+)?\b/gi,
  /\b(?:january|february|march|april|may|june|july|august|september|october|november|december) \d+(?:, \d{4})?\b/gi,
];

const STREET =
  '(?:street|st|avenue|ave|av|road|rd|boulevard|blvd|lane|ln|drive|dr|highway|hwy|parkway|pkwy|terrace|ter|turnpike|tpke)\\b';
/** These are also words in the titles of bills, so they need a number before or a town after. */
const PLACE =
  '(?:court|ct|place|pl|plaza|way|circle|cir|square|sq|trail|trl|path|loop|alley|pike|row|broadway)\\b';
const WORDS = "(?: [\\w./'’-]+)";
const any = (...patterns: (string | RegExp)[]) =>
  new RegExp(patterns.map((p) => (typeof p === 'string' ? p : p.source)).join('|'), 'i');

/** "S. 359" at the start is a Senate bill, but "S 123 Main St" is a house. */
const SENATE_BILL = new RegExp(`^s\\.? ?\\d+\\b(?!.* (?:${STREET}|${PLACE}))`, 'i');

/** A bill that names a post office gives its street; that is a title, not someone's home. */
const BILL_TITLE = new RegExp(`\\b(?:act|designate|postal service)\\b(?! ${STREET})`, 'i');

const PO_BOX = /\bp\.? ?o\.?[ -]?b(?:o?x\b|\.? ?#?\d)|\bpost[ -]office box\b/i;

/** Each says where someone lives whatever else is typed. */
const SURE = any(
  // A ZIP code, but not five digits of a longer number or of a record's ID
  /(?:^|[^\da-z$])[a-z]*\d{5}(?:-?\d{4})?(?!\d)/,
  PO_BOX,
  // Boxes and routes, private and military mail: "HC 2 Box 14", "PMB 12", "PSC 12", "FPO AP"
  /\b(?:box|bx|buzon|lockbox|drawer) (?:no\.? ?|number )?#?\d|\b(?:pmb|psc|cmr|hc|r\.?r|rfd|rural route)\.? ?#?\d|\b[afd]po,? a[aep]\b/,
  // "Apt 4", "Apt B", "Flat B, 12 Broadway"; "FL 10" is a district in Florida
  /^(?:apt|apartment|flat|unit|suite|ste|room|rm|floor|lot|trailer|trlr|building|bldg)\b\.? ?(?:#? ?\d+[a-z]?\b|[a-z]\b.*\d)/,
  /^(?:apt|apartment|suite|ste)\b\.? [a-z]\b|^(?:apt|unit|flat|ste)\d|^fl\.? ?\d+\b.*\d/,
  // Wisconsin's "W123 N456 Main St"
  /\b[nsew]\d+ ?[nsew]\d+\b/,
  // Puerto Rico
  /^(?:calle|avenida|ave|urb|urbanizacion|c\/)(?![a-z])/,
);

/** These are read as a home unless a bill's title explains them. */
const LIKELY = any(
  // "Jo, 12 Main St", "One Main Street", "Jo, 12 Fox Run"
  `(?:^|[^\\w-])(?:[nsew]?\\d+[a-z]?(?:[-/nsew]+\\d+)*|one|two|three|four|five|six|seven|eight|nine|ten)${WORDS}{1,4} ${STREET}`,
  `(?:^|[^\\w-])\\d+[a-z]?${WORDS}{0,4} ${PLACE}`,
  /, ?#?\d+[a-z]? [a-z]/,
  // "Jo Doe 12 Main"
  /^(?:(?!(?:the|of|for|and|to|in|on|by|with|bill|act|law|resolution|congress|house|senate|public|tax|class)\b)[a-z.'’-]+ ){2,3}\d+[a-z]? [a-z]/,
  // "Highway 12, Madison"
  /(?:^|[\s,])(?:u\.?s|m|cr|fm|sr|sh|(?:state |county )?(?:road|rd|route|rte|rt|highway|hwy))\.?[ -]\d+[a-z]?, ?[a-z]/,
  /\b(?:calle|avenida|urb|urbanizacion|cond|bo|barrio|carr|carretera|camino|paseo)\b\.? ?(?:[a-z.]+ ){0,4}#?\d/,
);
/** "Main St, …" and "County Rd A, …" */
const STREET_THEN = new RegExp(`\\w ${STREET}\\.?(?: [a-z]{1,2}\\b\\.?)?, ?(?!of\\b)(\\w.*)$`, 'i');
const PLACE_AT_END = new RegExp(`\\w ${PLACE}\\.?$`, 'i');

const isState = (text: string) => STATES.has(text.trim().toLowerCase().replace(/\.$/, ''));

/** "21st Century…", "9/11…" and "7(a)…", with no other number or comma, but not "5th Avenue". */
const NUMBERED_BILL = new RegExp(
  `^(?:\\d+(?:st|nd|rd|th)\\b(?! (?:${STREET}|${PLACE}|(?:floor|fl|unit|apt|suite)\\b))|9/11\\b|\\d+\\()[^\\d,]*$`,
  'i',
);
/** "2026 appropriations" and "2026 highway funding", but not "2026 N Oak" or "2026 Maple Apt B". */
const YEAR = new RegExp(
  `^20\\d\\d (?!(?!highway)${STREET}|${PLACE}|[nsew]{1,2}\\b|(?:.* )?(?:apt|unit|suite|rural route)\\b)[^\\d,#]+$`,
  'i',
);
// A unit letter can identify a home without a second number. In a bill
// title ending in "Act", the "a" in "Building a …" is an article.
const LETTERED_UNIT =
  /\b(?:apartment|apt|flat|unit|suite|ste|room|rm|floor|lot|trailer|trlr|building(?! a .+ act$)|bldg)\.? [a-z]\b/i;

/** Whether text that starts with a number is a search; one that ends in a state is an address. */
const isNumberedSearch = (text: string) =>
  !LETTERED_UNIT.test(text) &&
  (NUMBERED_BILL.test(text) ||
    (YEAR.test(text) && ![1, 2, 3].some((n) => isState(text.split(' ').slice(-n).join(' ')))));

/** Accents and wide characters off, for the patterns above. */
const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '');

const withoutCounts = (text: string) =>
  NOT_A_HOUSE.reduce((left, numbers) => left.replace(numbers, ' '), text.replace(SENATE_BILL, ' '));

/** Whether text that starts like a name or a bill still says where someone lives. */
function namesAHome(typed: string): boolean {
  const rest = withoutCounts(plain(typed));
  if (BILL_TITLE.test(rest)) return SURE.test(rest.replace(/ located at \d+ /i, ' '));
  if (SURE.test(rest) || LIKELY.test(rest)) return true;
  // "Main St, Madison", but not "Sarah Lane, California"
  const after = STREET_THEN.exec(rest)?.[1];
  if (after !== undefined && !isState(after)) return true;
  // "Elm House 12, Madison, WI" and "Elm Ct, Madison, WI"
  const comma = rest.lastIndexOf(',');
  const end = rest.slice(comma + 1);
  if (comma < 0 || !(isState(end) || isState(end.split(' ').at(-1) ?? ''))) return false;
  const [street = '', town] = rest.slice(0, comma).split(',');
  return /(?:^|[\s,#-])\d/.test(rest.slice(0, comma)) || (!!town && PLACE_AT_END.test(street));
}

/** Both boxes take less. Longer text is held back unread, so that no pattern can be slow. */
const LONGEST = 200;

/** Decides what was typed. Nothing here leaves the device. */
export function readQuestion(typed: string): Question {
  const text = typed.replace(/\s+/g, ' ').trim();
  if (!text) return { kind: 'help', text: `Type your street address, such as ${EXAMPLE}.` };
  if (text.length > LONGEST) return { kind: 'address', address: text };
  const state = STATES.get(text.toLowerCase().replace(/\.$/, ''));
  if (state) return { kind: 'state', id: state };
  if (PO_BOX.test(plain(text)) && !LIKELY.test(plain(text)))
    return {
      kind: 'help',
      home: true,
      text: 'A post office box does not say which district you live in. Your street address or five-digit ZIP code does.',
    };
  const whole = /^(\d{5})[- ]?\d{4}$/.exec(text)?.[1];
  if (whole) return { kind: 'zip', zip: whole };
  const zip = /(?:^|[\s,])(\d{5})(?:-\d{4})?$/.exec(withoutCounts(text))?.[1];
  // "Madison, WI 53703" has no street, so only its ZIP code can help.
  if (zip && !/\d/.test(text.replace(/\d{5}(-\d{4})?$/, ''))) return { kind: 'zip', zip };
  if ((!/^\d/.test(text) || isNumberedSearch(text)) && !namesAHome(text))
    return { kind: 'name', name: text };
  if (/^[\d-]+$/.test(text)) {
    const help = 'A ZIP code has five digits. A street address works too.';
    // "537033" is a ZIP code mistyped; "1234" may be a bill.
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

/**
 * `zip-districts-by-prefix.txt`: the Congress on the first line, then `wi-3 546:01,03 …` per line,
 * where `546:01,03` is 54601 and 54603.
 */
export function districtsOfZip(file: string, zip: string, congress: number): string[] | null {
  const [stamp, ...lines] = file.split('\n');
  if (Number(stamp) !== congress) return null;
  const prefix = ` ${zip.slice(0, 3)}:`;
  const lists = (line: string) => {
    const at = line.indexOf(prefix);
    if (at < 0) return false;
    // Only this group's endings: the next group on the line belongs to other ZIP codes.
    const [ends = ''] = line.slice(at + prefix.length).split(' ', 1);
    return ends.split(',').includes(zip.slice(3));
  };
  return lines.filter(lists).map((line) => line.split(' ', 1)[0] ?? '');
}

/** Both boxes accept a state even when neither can safely match a district. */
export const OUTDATED_DISTRICTS: Answer = {
  kind: 'help',
  text: 'These districts are for a different Congress. Type your state to browse the records on file.',
};

export function answerZip(file: string, zip: string, congress: number): Answer {
  const ids = districtsOfZip(file, zip, congress);
  if (!ids) return OUTDATED_DISTRICTS;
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
