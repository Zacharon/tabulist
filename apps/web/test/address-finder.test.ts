import { existsSync, readFileSync } from 'node:fs';
import { HOUSE_SEATS } from '@civic-ledger/core';
import { describe, expect, it, vi } from 'vitest';
import {
  answerCensus,
  answerZip,
  CENSUS_GEOCODER,
  censusUrl,
  congressOn,
  districtsOfZip,
  readQuestion,
} from '../src/lib/finder/lookup';
import { fetchText, ZIP_FILE } from '../src/lib/finder/mount';
import { answerName, namesFile } from '../src/lib/finder/names';
import { districtId, parsePlace, placeHref } from '../src/lib/finder/places';
import { searchPlaces } from '../src/lib/finder/search-places';
import { mountSiteSearch } from '../src/lib/finder/site-search';
import { STATE_NAMES } from '../src/lib/states';

const zipFile = readFileSync(
  new URL('../public/zip-districts-by-prefix.txt', import.meta.url),
  'utf8',
);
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
    for (const text of ['', '1234', 'PO Box 12, Madison, WI', 'P.O. Box 9'])
      expect(readQuestion(text).kind).toBe('help');
  });
});

describe('a bill in the search box', () => {
  it.each([
    '21st Century ROAD to Housing Act',
    '250th Anniversary',
    '9/11 victims',
    '7(a) Loan Agent Oversight Act',
    '2026 appropriations',
    '2026 National Defense Authorization Act',
    '2026 highway funding',
    '2026 Apartment Safety Act',
    '2026 Building Standards',
    '2026 Building a Better Future Act',
  ])('is not taken for an address or a ZIP code: %s', (typed) => {
    expect(readQuestion(typed)).toEqual({ kind: 'name', name: typed });
  });

  it.each([
    '21st Floor, 12 Main St',
    '21st Floor Apt B',
    '21st Street NW',
    '5th Avenue New York',
    '42nd Street New York',
    '3rd St Austin TX',
    '2026 Ave B',
    '2026 Maple Path',
    '2026 Rural Route',
    '5th Avenue 350',
    '21st St Madison 53703',
    '1600 Maple',
    '2026 Oak Ave',
    '2026 N Oak',
    '2026 Broadway',
    '2026 Old Mill Rd Madison',
    '2026 Maple, Madison',
    '2026 Maple Madison WI',
    '2026 Maple Charleston West Virginia',
    '2026 Maple Apt B',
    '2026 Maple Apartment B',
    '2026 Maple Ste. C',
    '2026 Maple Building D',
    '2026 Maple Building A Madison',
    '2026 Maple Flat A',
    '2026 Maple Room F',
    '2026 Maple Apt. B',
    '2026 Maple 53703',
  ])('stays off the page address when it could be a home: %s', (typed) => {
    expect(readQuestion(typed).kind).toBe('address');
  });

  it.each(['2026 P.O. Box', '2nd Post Office Box'])('knows a post office box: %s', (typed) => {
    expect(readQuestion(typed)).toMatchObject({ kind: 'help', home: true });
  });
});

it('gives up on a list whose download breaks off', async () => {
  const text = () => Promise.reject(new TypeError('terminated'));
  vi.stubGlobal('fetch', async () => ({ ok: true, text }));
  await expect(fetchText(ZIP_FILE)).resolves.toBeNull();
  vi.unstubAllGlobals();
});

it('gives up on a list that does not arrive in 15 seconds', async () => {
  const clock = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(clock.signal);
  vi.stubGlobal(
    'fetch',
    (_: string, { signal }: RequestInit) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason));
      }),
  );
  const list = fetchText(ZIP_FILE);
  expect(timeout).toHaveBeenCalledWith(15_000);
  clock.abort();
  await expect(list).resolves.toBeNull();
  timeout.mockRestore();
  vi.unstubAllGlobals();
});

describe('a name in the address box', () => {
  const file = namesFile([
    { slug: 'ted-cruz', fullName: 'Ted Cruz', state: 'TX', district: null },
    { slug: 'mike-lee', fullName: 'Mike Lee', state: 'UT', district: null },
    { slug: 'susie-lee', fullName: 'Susie Lee', state: 'NV', district: 3 },
  ]);

  it('opens the one member meant, asks when several fit, and never guesses at a typo', () => {
    expect(readQuestion(' Ted  Cruz ')).toEqual({ kind: 'name', name: 'Ted Cruz' });
    expect(answerName(file, 'Ted Cruz')).toEqual({ kind: 'go', href: '/people/ted-cruz' });
    expect(answerName(file, 'lee')).toMatchObject({
      kind: 'choices',
      links: [
        { href: '/people/mike-lee', label: 'Mike Lee (Utah)' },
        { href: '/people/susie-lee', label: 'Susie Lee (Nevada, District 3)' },
      ],
    });
    expect(answerName(file, 'ted curz')).toMatchObject({
      kind: 'choices',
      text: 'Did you mean:',
      links: [{ label: 'Ted Cruz (Texas)' }],
    });
  });

  it('explains a street without a house number', () => {
    for (const typed of ['Main Street', 'Main St, Madison, WI'])
      expect(answerName(file, typed)).toMatchObject({ kind: 'help' });
  });
});

describe('the masthead search', () => {
  /** What a search does: opens a page, sends the form to `/search?q=…`, or says something. */
  function send(typed: string) {
    let submit = (_: { preventDefault(): void }) => {};
    let sent = true;
    const said: string[] = [];
    const opened: string[] = [];
    const clicks: (() => void)[] = [];
    const element = () => ({
      append() {},
      addEventListener: (_: string, click: () => void) => clicks.push(click),
      set textContent(text: string) {
        said.push(text);
      },
    });
    vi.stubGlobal('document', { createElement: element });
    const input = { value: typed };
    const parts: Record<string, unknown> = {
      'input[type=search]': input,
      '[data-search-status]': { replaceChildren() {}, append() {} },
    };
    const form = {
      dataset: {},
      querySelector: (selector: string) => parts[selector],
      addEventListener: (_: string, listener: typeof submit) => {
        submit = listener;
      },
    };
    mountSiteSearch(form as unknown as HTMLFormElement, (href) => opened.push(href));
    submit({
      preventDefault: () => {
        sent = false;
      },
    });
    return { sent, said, opened, clicks, input };
  }

  it.each([
    'Apt 4, 12 Main St, Madison, WI 53703',
    'Apt 4, 12 Main St, Madison, WI',
    'Apt 4 12 Broadway',
    'Flat B, 12 High Road',
    '#4, 12 Main St',
    'Jo Doe, 12 Fox Run',
    'Jo Doe, 450 Maple Madison WI',
    'Calle Luna 14',
    'Urb. Las Gladiolas 150 Calle A, San Juan',
    'HC 2 Box 14, Ely, MN',
    'W123 N456 Main St',
    'N6W23001 Bluemound Rd',
    'One Main Street, Madison',
    'Main St, Madison, WI',
    'Elm House 12, Madison, WI',
    'The White House, 1600 Pennsylvania Avenue NW',
    'Madison 53703 WI',
    'Madison,WI53703',
    // A word from a bill's title does not outweigh a ZIP code, a unit or a grid number.
    'Apt 4, 12 Act St, Madison, WI 53703',
    'Jo Doe, 123 Postal Service Rd, Madison, WI 53703',
    'W123 N456 Postal Service Rd',
    // "of" and "S" come before a house number too.
    'Jo Doe of 12 Main St',
    'Care of 123 Main St',
    'Jo Doe S 123 Main St',
    'S 123 Oak Ct',
    'S 123 Broadway',
    'Jo Doe 12 Main',
    'Jo Doe 450 Maple Madison WI',
    'Jo Doe\n12 Main St\nMadison, WI',
    'Apt B Main St',
    'RR 2, Madison',
    'Rural Route 2',
    'Highway 12, Madison, WI',
    'US-12, Madison, WI',
    'County Rd A, Madison, WI',
    'PMB 123',
    'PSC 1234, APO AE',
    'USS Example, FPO AP',
    'Urbanización Villa Carolina 4',
    'Carr. 2 Km 45',
    'Oak Way, Madison, WI',
    'Elm Cir, Madison, WI',
    'Pine Ct, Madison, WI',
    'Oak Pl, Madison, WI',
    'Fox Trail, Madison, WI',
    '１２ Main St',
  ])('keeps an address on the page: %s', async (typed) => {
    const { sent, said } = send(typed);
    expect(sent).toBe(false);
    await vi.waitFor(() => expect(said.join(' ')).toContain('the box on the home page'));
  });

  it.each(['PO Box 12, Madison, WI 53703', 'P.O.Box 9', 'Post Office Box 9', 'Jo Doe, PO Box 12'])(
    'says what works in place of a post office box: %s',
    async (typed) => {
      const { sent, said } = send(typed);
      expect(sent).toBe(false);
      await vi.waitFor(() =>
        expect(said.join(' ')).toContain('Your street address or five-digit ZIP code does'),
      );
    },
  );

  it('reads a ZIP code with its last four digits as that ZIP code', () => {
    for (const typed of ['537031234', '53703 1234', '53703-1234'])
      expect(readQuestion(typed)).toEqual({ kind: 'zip', zip: '53703' });
  });

  it('searches for what was held back only once the visitor asks', async () => {
    const { said, opened, clicks, input } = send('Two Lane Highway, Ohio & more');
    input.value = '12 Main St';
    await vi.waitFor(() => expect(said).toContain('Not an address? Search for it'));
    expect(opened).toEqual([]);
    clicks[0]?.();
    expect(opened).toEqual(['/search?q=Two+Lane+Highway%2C+Ohio+%26+more&anyway=1']);
  });

  it('does not offer to send a ZIP code that is split or could not be looked up', async () => {
    vi.stubGlobal('fetch', async () => new Response(zipFile));
    vi.useFakeTimers({ now: new Date(2026, 11, 25), toFake: ['Date'] });
    const split = send('60614');
    await vi.waitFor(() => expect(split.said.join(' ')).toContain('is split between'));
    vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }));
    const failed = send('53703');
    await vi.waitFor(() => expect(failed.said.join(' ')).toContain('did not load'));
    vi.useRealTimers();
    for (const { said, clicks } of [split, failed]) {
      expect(said.join(' ')).not.toContain('Not an address?');
      expect(clicks).toEqual([]);
    }
  });

  it('offers a state instead of an address when the ZIP list belongs to the previous Congress', async () => {
    vi.stubGlobal('fetch', async () => new Response('119\nwi-2 537:03\n'));
    vi.useFakeTimers({ now: new Date(2027, 0, 3), toFake: ['Date'] });
    try {
      const { said, opened, clicks } = send('53703');
      await vi.waitFor(() =>
        expect(said.join(' ')).toContain('different Congress. Type your state'),
      );
      expect(opened).toEqual([]);
      expect(clicks).toEqual([]);
      const state = send('Wisconsin');
      await vi.waitFor(() => expect(state.opened).toEqual(['/state/wi']));
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds back text too long to be read', () => {
    expect(readQuestion('farm bill '.repeat(19)).kind).toBe('name');
    expect(readQuestion('farm bill '.repeat(21)).kind).toBe('address');
  });

  it('reads very long text in a moment', () => {
    const start = performance.now();
    for (const part of ['1 aaaaaaaaaa ', '1', 'calle ', 'x st ', 'a, ', 's 1 ', '1/'])
      readQuestion(`a ${part.repeat(50_000 / part.length)}`);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it.each([
    'Bernie Sanders',
    'George Wesley Street, of Virginia, to be Director',
    'Smith, John',
    'Sarah Lane, California',
    'George Street, Virginia',
    'TX-10',
    'FL 10',
    'fl 1',
    'Fl. 12',
    'Texas 10th district',
    'House District 12, Florida',
    'HR 1',
    'HR 10545',
    'S10001',
    'Pub. L. 119-12345',
    'House Bill 1234, Texas',
    'Executive Order 14110',
    'H.Con.Res. 14',
    'S. 359 judicial ethics',
    '1234',
    'Main Street Parity Act',
    'Wall Street reform',
    'Title 7 of the Dodd-Frank Wall Street Reform',
    'Route 66 Centennial',
    'COVID-19 Origin Act of 2023',
    'National Defense Authorization Act for Fiscal Year 2026',
    'Condemning the violent June 2025 riots in Los Angeles, California',
    'Providing for consideration of the bill (H.R. 11244) to authorize appropriations',
    'Duties in Accord With Presidential Proclamation 10414”.',
    'To designate the facility of the United States Postal Service located at 119 Main Street in Plains, Georgia',
  ])('still searches for a name, a place or a bill: %s', (typed) => {
    expect(send(typed)).toMatchObject({ sent: true, said: [] });
  });
});

describe('places in a search', () => {
  const labels = (typed: string) => searchPlaces(typed).map((p) => p.label);

  it('finds a state or a district that exists', () => {
    expect(searchPlaces('Texas')).toEqual([{ href: '/state/tx', label: 'Texas' }]);
    for (const typed of ['TX-10', 'tx 10', 'Texas 10th district'])
      expect(searchPlaces(typed)[0]?.href, typed).toBe('/district/tx-10');
    expect(labels('senators from West Virginia')).toEqual(['West Virginia']);
    expect(labels('Wyoming 1')).toEqual(['Wyoming']);
    expect(labels('TX-99')).toEqual(['Texas']);
  });

  it('does not read a state into other words', () => {
    for (const typed of ['HR 1', 'Farm bill', 'in', 'me too', 'Bernie Sanders'])
      expect(labels(typed), typed).toEqual(typed === 'in' ? ['Indiana'] : []);
  });
});

it('knows which Congress sits on a day', () => {
  expect(congressOn(new Date(2026, 11, 24))).toBe(119);
  expect(congressOn(new Date(2027, 0, 2))).toBe(119);
  expect(congressOn(new Date(2027, 0, 3))).toBe(120);
  expect(congressOn(new Date(2028, 0, 1))).toBe(120);
});

describe('ZIP codes', () => {
  it('goes straight to a district, a whole state, or a choice when the code is split', () => {
    expect(answerZip(zipFile, '53703', 119)).toEqual({ kind: 'go', href: '/district/wi-2' });
    expect(answerZip(zipFile, '82001', 119)).toEqual({ kind: 'go', href: '/state/wy' });
    expect(answerZip(zipFile, '60614', 119)).toMatchObject({
      kind: 'choices',
      links: [{ href: '/district/il-5' }, { href: '/district/il-7' }],
    });
  });

  it('never guesses for an unknown code or another Congress', () => {
    expect(answerZip(zipFile, '00000', 119)).toMatchObject({ kind: 'help' });
    expect(answerZip(zipFile, '53703', 120)).toMatchObject({ kind: 'help' });
  });

  it('matches the first three digits and the last two inside one group', () => {
    const file = '119\nwi-2 535:01,43 537:03\nwi-3 535:43,90 546:01,03\nwy 820:01\n';
    const of = (zip: string) => districtsOfZip(file, zip, 119);
    // Two districts share 535, and one code in it is split between them.
    expect(of('53501')).toEqual(['wi-2']);
    expect(of('53590')).toEqual(['wi-3']);
    expect(of('53543')).toEqual(['wi-2', 'wi-3']);
    // The first three digits are listed but the code is not, even if its ending is in another group.
    for (const zip of ['53503', '53701', '54643', '54690', '82003'])
      expect(of(zip), zip).toEqual([]);
    // An ending is never read across two others, nor a prefix out of the middle of a group.
    for (const zip of ['53514', '01535', '43537', '00119']) expect(of(zip), zip).toEqual([]);
  });

  it('says a code is not listed when only its first three digits are', () => {
    expect(zipFile).toMatch(/\nwi-2 [^\n]*\b537:/);
    expect(districtsOfZip(zipFile, '53799', 119)).toEqual([]);
    expect(answerZip(zipFile, '53799', 119)).toMatchObject({
      kind: 'help',
      text: expect.stringContaining('No district is listed for ZIP code 53799'),
    });
  });

  it('writes each group of first digits once per district', () => {
    const [, ...lines] = zipFile.trim().split('\n');
    for (const line of lines) {
      expect(line).toMatch(/^[a-z]{2}(-\d+)?( \d{3}:\d\d(,\d\d)*)+$/);
      const prefixes = [...line.matchAll(/ (\d{3}):/g)].map((m) => m[1]);
      expect(new Set(prefixes).size).toBe(prefixes.length);
    }
  });

  it('left its old address, so a page opened before the change says the list did not load', () => {
    // Old code would read the grouped list without an error and call every ZIP code unlisted.
    expect(existsSync(new URL('../public/zip-districts.txt', import.meta.url))).toBe(false);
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
    expect(answerCensus(census(match('5502')), 119)).toEqual({
      kind: 'go',
      href: '/district/wi-2',
    });
    expect(answerCensus(census(match('5600')), 119)).toEqual({ kind: 'go', href: '/state/wy' });
    expect(answerCensus(census(match('1198')), 119)).toEqual({ kind: 'go', href: '/state/dc' });
  });

  it('asks when several places match, but not when they share a district', () => {
    expect(answerCensus(census(match('5502'), match('1705')), 119)).toMatchObject({
      kind: 'choices',
      links: [
        { href: '/district/wi-2', label: 'Wisconsin, District 2' },
        { href: '/district/il-5' },
      ],
    });
    expect(answerCensus(census(match('5502'), match('5502')), 119)).toEqual({
      kind: 'go',
      href: '/district/wi-2',
    });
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
    const code = ['mount', 'lookup', 'names', 'site-search']
      .map((name) => read(`../src/lib/finder/${name}.ts`))
      .join('\n');
    expect(code).not.toMatch(/localStorage|sessionStorage|document\.cookie|console\.|sendBeacon/);
    // Whole files only, each named by a constant, so nothing typed can be part of a request.
    expect(code.match(/\bfetch\([^)]*\)/g)).toEqual([
      'fetch(path, { signal: AbortSignal.timeout(TIMEOUT_MS)',
    ]);
    expect(code.match(/fetchText\([^)]*\)/g)?.toSorted()).toEqual([
      'fetchText(NAMES_FILE)',
      'fetchText(ZIP_FILE)',
      'fetchText(ZIP_FILE)',
    ]);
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
