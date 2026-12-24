import { HOUSE_SEATS } from '@civic-ledger/core';
import { STATE_NAMES } from '../states';
import { districtId, placeHref, placeName } from './places';

const NAMES = Object.entries(STATE_NAMES).map(
  ([code, name]) => [code, name.toLowerCase()] as const,
);

/** The state or district a search names: "Texas", "tx", "TX-10", "senators from Texas". */
export function searchPlaces(typed: string): { href: string; label: string }[] {
  const text = ` ${typed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
  // The longest name wins, so West Virginia is not also Virginia.
  const [named] = NAMES.filter(([, name]) => text.includes(` ${name.replace(/\./g, '')} `)).sort(
    (a, b) => b[1].length - a[1].length,
  );
  const code = named?.[0] ?? /^ ([a-z]{2})(?: \d+)? $/.exec(text)?.[1]?.toUpperCase();
  if (!code || !Object.hasOwn(STATE_NAMES, code)) return [];
  const place = (id: string) => ({ href: placeHref(id), label: placeName(id) });
  const state = place(districtId(code, 0));
  const number = Number(/ (\d{1,2})(?:st|nd|rd|th)? /.exec(text)?.[1] ?? 0);
  const seats = HOUSE_SEATS[code] ?? 1;
  return number > 0 && number <= seats && seats > 1
    ? [place(districtId(code, number)), state]
    : [state];
}
