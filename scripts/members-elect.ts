/**
 * Writes `data/curated/members_elect/<congress>.yaml`: who won each House seat, from the list
 * the Clerk of the House publishes between an election and the first day of the new Congress.
 *
 *   curl -o elect.xml https://clerk.house.gov/xml/lists/unofficial-120-member-elect-data.xml
 *   pnpm exec tsx scripts/members-elect.ts elect.xml 120
 *
 * The extract is committed, not fetched on every refresh, because the Clerk takes the list
 * down once members are sworn in. Offices, phone numbers and home towns are left out.
 * Puerto Rico is left out too: its resident commissioner serves four years (48 U.S.C. 891) and
 * was not up for election, although the list carries the seat.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [file, congress] = process.argv.slice(2);
if (!file || !/^\d{3}$/.test(congress ?? ''))
  throw new Error('Usage: tsx scripts/members-elect.ts <member-elect xml> <congress>');

const PARTIES: Readonly<Record<string, string>> = {
  D: 'Democrat',
  R: 'Republican',
  I: 'Independent',
};
const NOT_UP = new Set(['PR']);
/** The Clerk still writes American Samoa with its old FIPS code. */
const STATE_CODES: Readonly<Record<string, string>> = { AQ: 'AS' };

const xml = readFileSync(file, 'utf8');
const one = (source: string, pattern: RegExp, what: string) => {
  const value = pattern.exec(source)?.[1]?.trim();
  if (!value) throw new Error(`No ${what} in: ${source.slice(0, 200)}`);
  return value;
};
const entities: Readonly<Record<string, string>> = { amp: '&', apos: "'", quot: '"' };
const decode = (text: string) =>
  text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&(amp|apos|quot);/g, (_, name: string) => entities[name] ?? '');

if (one(xml, /<congress-num>(\d+)</, 'congress number') !== congress)
  throw new Error(`The file is not about the ${congress}th Congress`);
const published = new Date(`${one(xml, /publish-date="([^"]+)"/, 'publish date')} UTC`)
  .toISOString()
  .slice(0, 10);

const winners = [...xml.matchAll(/<member>([\s\S]*?)<\/member>/g)]
  .map(([, member = '']) => {
    const seat = one(member, /<statedistrict>([A-Z]{2}\d{2})</, 'seat');
    const code = one(member, /<party>([^<]+)</, `party for ${seat}`);
    const party = PARTIES[code];
    if (!party) throw new Error(`${seat}: unknown party code ${code}`);
    const day = one(member, /<elected-date date="(\d{8})"/, `election date for ${seat}`);
    return {
      state: STATE_CODES[seat.slice(0, 2)] ?? seat.slice(0, 2),
      district: Number(seat.slice(2)),
      bioguide: one(member, /<bioguideID>([A-Z]\d{6})</, `Bioguide id for ${seat}`),
      name: decode(one(member, /<official-name>([^<]+)</, `name for ${seat}`)),
      party,
      elected_on: day.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3'),
    };
  })
  .filter((w) => !NOT_UP.has(w.state))
  .sort((a, b) => a.state.localeCompare(b.state) || a.district - b.district);
if (winners.length < 435) throw new Error(`Only ${winners.length} winners found`);

const lines = [
  '# Written by scripts/members-elect.ts. Do not edit by hand: run it on a newer list.',
  'schema_version: 1',
  `congress: ${congress}`,
  `source_url: https://clerk.house.gov/xml/lists/unofficial-${congress}-member-elect-data.xml`,
  `published_on: '${published}'`,
  'winners:',
  ...winners.map(
    (w) =>
      `  - { state: '${w.state}', district: ${w.district}, bioguide: ${w.bioguide}, name: ${JSON.stringify(w.name)}, party: ${w.party}, elected_on: '${w.elected_on}' }`,
  ),
];
const out = join(import.meta.dirname, `../data/curated/members_elect/${congress}.yaml`);
writeFileSync(out, `${lines.join('\n')}\n`);
console.log(`${winners.length} winners, published ${published}`);
