/** The saved records anyone may download, described once for `/data` and `/llms.txt`. */
export interface DataFile {
  /** Under `/data/v1/`. `<slug>` and the like stand for one of many. */
  path: string;
  about: string;
  /** A real one to open, when `path` stands for many. */
  example?: string;
}

export const DATA_FILES: DataFile[] = [
  {
    path: 'members.csv',
    about:
      'Everyone in Congress now, one row each: seat, votes missed, money raised, office phone and website. Opens in any spreadsheet.',
  },
  {
    path: 'members.json',
    about:
      'The same people as JSON, with every column Explore can sort by. `slug` names a member in every other file.',
  },
  {
    path: 'people/<slug>.json',
    example: 'people/tammy-baldwin-b001230.json',
    about:
      'Everything on file for one member: profile, contact, money by election cycle, scores and every vote. `positions` has one letter for each line of votes.txt: y yes, n no, p present, x did not vote, - not a vote they could cast.',
  },
  {
    path: 'congress.json',
    about:
      'Roll calls with the current roster in one download. For a vote, read members[i].positions[vote.line]. The codes are y (yea), n (nay), p (present), x (not voting) and - (no position on file).',
  },
  {
    path: 'votes.txt',
    about:
      'Every roll call in the two Congresses on file, one JSON record a line, newest first, with what the vote was on and the count by party.',
  },
  {
    path: 'measures.txt',
    about:
      'The bills, resolutions and nominees those roll calls were on. The first half is words to search, one line each; after the blank line, one JSON record a line in the same order, with the latest vote.',
  },
  {
    path: 'races.json',
    about: 'Every House and Senate seat in the latest election cycle, with who holds it.',
  },
  {
    path: 'races/<seat>.json',
    example: 'races/ga-senate.json',
    about:
      'One seat: everyone registered with the FEC, their reported money and outside spending. Seats look like ga-senate, ga-10 or ak-al.',
  },
  { path: 'policy-areas.json', about: 'The policy areas that bills and votes are sorted into.' },
  {
    path: 'sources.json',
    about:
      'Each source, its terms, and when it was last loaded. Read this for how fresh a figure is.',
  },
];
