/**
 * Writes `apps/web/public/zip-districts-by-prefix.txt`: which House districts each ZIP code
 * touches, for the address box on the home page (docs/CAPABILITIES.md). Codes that share their
 * first three digits are written once per district, so `546:01,03` is 54601 and 54603. Run it
 * again when districts change:
 *
 *   curl -o cd.txt https://www2.census.gov/geo/docs/maps-data/data/rel2020/cd-sld/tab20_cd11920_zcta520_natl.txt
 *   pnpm exec tsx scripts/zip-districts.ts cd.txt 119
 *
 * Source: U.S. Census Bureau relationship file, congressional districts to 2020 ZIP Code
 * Tabulation Areas (public domain). A ZIP that only touches a district over water is not
 * listed there. Post office box ZIPs have no area, so they are missing by design.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { districtId, stateOfFips } from '../apps/web/src/lib/finder/places';

const [file, congress] = process.argv.slice(2);
if (!file || !/^\d{3}$/.test(congress ?? ''))
  throw new Error('Usage: tsx scripts/zip-districts.ts <relationship file> <congress>');

const [header = '', ...lines] = readFileSync(file, 'utf8')
  .replace(/^\uFEFF/, '')
  .split(/\r?\n/);
const names = header.split('|');
const column = (name: string) => {
  const at = names.indexOf(name);
  if (at < 0) throw new Error(`The file has no column ${name}`);
  return at;
};
const district = column(`GEOID_CD${congress}_20`);
const zip = column('GEOID_ZCTA5_20');
const land = column('AREALAND_PART');

const byDistrict = new Map<string, string[]>();
for (const line of lines) {
  const cells = line.split('|');
  const geoid = cells[district] ?? '';
  const code = cells[zip] ?? '';
  const state = stateOfFips(geoid.slice(0, 2));
  // "ZZ" is water that belongs to no district.
  if (!state || !/^\d{2}$/.test(geoid.slice(2)) || !/^\d{5}$/.test(code)) continue;
  if (!(Number(cells[land]) > 0)) continue;
  const id = districtId(state, Number(geoid.slice(2)));
  byDistrict.set(id, [...(byDistrict.get(id) ?? []), code]);
}

/** 54601, 54603 and 54701 become `546:01,03 547:01`. */
function grouped(codes: string[]): string {
  const byPrefix = new Map<string, string[]>();
  for (const code of codes.sort()) {
    const prefix = code.slice(0, 3);
    byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), code.slice(3)]);
  }
  return [...byPrefix].map(([prefix, ends]) => `${prefix}:${ends.join(',')}`).join(' ');
}

if (byDistrict.size < 435) throw new Error(`Only ${byDistrict.size} districts found`);
const body = [...byDistrict]
  .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
  .map(([id, codes]) => `${id} ${grouped(codes)}`);
const out = join(import.meta.dirname, '../apps/web/public/zip-districts-by-prefix.txt');
writeFileSync(out, `${[congress, ...body].join('\n')}\n`);
console.log(`${byDistrict.size} districts, ${new Set([...byDistrict.values()].flat()).size} ZIPs`);
