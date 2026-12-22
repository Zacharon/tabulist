import { type Seat, seatKey } from './seat';

/**
 * States and territories with one House seat (apportionment, 2020 census). The FEC files
 * their candidates with district "00", "01" or nothing; congress-legislators uses 0. In
 * these places every House registration belongs to the at-large seat (DECISIONS A93).
 */
export const SINGLE_SEAT_STATES: ReadonlySet<string> = new Set([
  'AK',
  'DE',
  'ND',
  'SD',
  'VT',
  'WY',
  'DC',
  'AS',
  'GU',
  'MP',
  'PR',
  'VI',
]);

/**
 * Voting House seats per state since the 2020 census apportionment (435 in all), in force for
 * the elections of 2022 to 2030. Source: U.S. Census Bureau, 2020 Apportionment Results, table 1.
 */
export const HOUSE_SEATS: Readonly<Record<string, number>> = {
  ...{ AL: 7, AK: 1, AZ: 9, AR: 4, CA: 52, CO: 8, CT: 5, DE: 1, FL: 28, GA: 14, HI: 2, ID: 2 },
  ...{ IL: 17, IN: 9, IA: 4, KS: 4, KY: 6, LA: 6, ME: 2, MD: 8, MA: 9, MI: 13, MN: 8, MS: 4 },
  ...{ MO: 8, MT: 2, NE: 3, NV: 4, NH: 2, NJ: 12, NM: 3, NY: 26, NC: 14, ND: 1, OH: 15, OK: 5 },
  ...{ OR: 6, PA: 17, RI: 2, SC: 7, SD: 1, TN: 9, TX: 38, UT: 4, VT: 1, VA: 11, WA: 10, WV: 2 },
  ...{ WI: 8, WY: 1 },
};

export interface FiledRow {
  /** FEC CAND_OFFICE: 'H' or 'S'. */
  office: string;
  state: string;
  /** District as filed: null = blank. */
  district: number | null;
}

export type Placement =
  | { seat: Seat; seatKey: string }
  | { seat: null; chamber: 'house' | 'senate'; state: string; districtAsFiled: number | null };

/**
 * Decides which seat a filed row belongs to. A row belongs to a seat only when that seat
 * exists (`existing` holds the keys of seats with a current or apportioned office); a
 * blank district in a state with several districts, "00" there, or a district past the
 * state's last one is "as filed" with no seat, never an invented one.
 */
export function placeRow(row: FiledRow, existing: ReadonlySet<string>): Placement {
  const chamber = row.office === 'S' ? 'senate' : 'house';
  let seat: Seat;
  if (chamber === 'senate') {
    seat = { chamber, state: row.state, district: null };
  } else if (SINGLE_SEAT_STATES.has(row.state)) {
    seat = { chamber, state: row.state, district: 0 };
  } else if (row.district === null || row.district === 0) {
    // Blank or "00" in a state with several districts: no seat can be named.
    return { seat: null, chamber, state: row.state, districtAsFiled: row.district };
  } else {
    seat = { chamber, state: row.state, district: row.district };
  }
  const key = seatKey(seat);
  if (!existing.has(key)) {
    return {
      seat: null,
      chamber,
      state: row.state,
      districtAsFiled: chamber === 'senate' ? null : row.district,
    };
  }
  return { seat, seatKey: key };
}
