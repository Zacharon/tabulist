import { STATE_NAMES } from '../states';

/** Census (FIPS) codes for the places that send someone to Congress. */
const FIPS: Record<string, string> = {
  '01': 'AL',
  '02': 'AK',
  '04': 'AZ',
  '05': 'AR',
  '06': 'CA',
  '08': 'CO',
  '09': 'CT',
  '10': 'DE',
  '11': 'DC',
  '12': 'FL',
  '13': 'GA',
  '15': 'HI',
  '16': 'ID',
  '17': 'IL',
  '18': 'IN',
  '19': 'IA',
  '20': 'KS',
  '21': 'KY',
  '22': 'LA',
  '23': 'ME',
  '24': 'MD',
  '25': 'MA',
  '26': 'MI',
  '27': 'MN',
  '28': 'MS',
  '29': 'MO',
  '30': 'MT',
  '31': 'NE',
  '32': 'NV',
  '33': 'NH',
  '34': 'NJ',
  '35': 'NM',
  '36': 'NY',
  '37': 'NC',
  '38': 'ND',
  '39': 'OH',
  '40': 'OK',
  '41': 'OR',
  '42': 'PA',
  '44': 'RI',
  '45': 'SC',
  '46': 'SD',
  '47': 'TN',
  '48': 'TX',
  '49': 'UT',
  '50': 'VT',
  '51': 'VA',
  '53': 'WA',
  '54': 'WV',
  '55': 'WI',
  '56': 'WY',
  '60': 'AS',
  '66': 'GU',
  '69': 'MP',
  '72': 'PR',
  '78': 'VI',
};

export const stateOfFips = (code: string): string | undefined => FIPS[code];

/**
 * The part of an address that names a place: `wi-3`, or just `wy` where one member serves the
 * whole state (Census numbers those districts 00, or 98 for delegates).
 */
export function districtId(state: string, district: number): string {
  const code = state.toLowerCase();
  return district === 0 || district === 98 ? code : `${code}-${district}`;
}

export interface Place {
  /** Upper-case state or territory code. */
  state: string;
  /** null = one member serves the whole state. */
  district: number | null;
}

export function parsePlace(id: string): Place | null {
  const match = /^([a-z]{2})(?:-([1-9]\d?))?$/.exec(id);
  if (!match?.[1]) return null;
  return { state: match[1].toUpperCase(), district: match[2] ? Number(match[2]) : null };
}

/** The page for one place: a district's, or the state's where one member serves it all. */
export function placeHref(id: string): string {
  return id.includes('-') ? `/district/${id}` : `/state/${id}`;
}

export const stateName = (code: string): string => STATE_NAMES[code] ?? code;

/** "Wisconsin’s 3rd district" is how people say it; the page title uses "District 3". */
export function placeName(id: string): string {
  const place = parsePlace(id);
  if (!place) return id;
  return place.district === null
    ? stateName(place.state)
    : `${stateName(place.state)}, District ${place.district}`;
}
