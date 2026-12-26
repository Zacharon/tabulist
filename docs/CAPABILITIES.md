# Capability contract

Applies the owner's human-usable / agent-native feature standard
(vault `00_SYSTEM/AGENT_NATIVE_HUMAN_USABLE_STANDARD.md`). Every capability is one
handler in `packages/core`, registered in `packages/core/src/capabilities/registry.ts`
with a stable name, version, zod input/output schema and read/write class. The web
UI, `/api/v1` and the MCP server all dispatch through that registry.

## Principal model (v1)

- **Public reader** (anonymous human or agent): all `read` capabilities. Rate
  limited per IP (API) / per MCP session. No elevated rights from any input.
- **Operator** (owner, CLI on a trusted machine with DB credentials): ingest runs.
- **Curator** (anyone, human or agent): proposes curated data by editing
  `data/curated/**` on a branch. **Approval is human-only**: the owner merges.
  `pnpm curate:validate` runs the same zod schemas the loader uses.

There are no user accounts in v1. The system does not claim to verify identity
for public reads; it does not need to.

## Capabilities

[Following Congress](CONSTITUENT_FLOW.md) describes the shared vote download,
shareable links, local member selection and quiz. The browser makes no account writes.

[Payment records and district lookup](PAYMENTS.md) expose `payments.list@1` (GET) and `address.lookup@1` (POST with explicit Census consent and no response caching). Both are public reads.

The [federal committee browser](COMMITTEES.md) uses `committees.list@1` via `GET /api/v1/committees.list` and MCP `committees_list`.

The [state and local directory](DIRECTORY.md) is a separate dated publication.
`directory.list@1` is a public read at `GET /api/v1/directory.list` and MCP
`directory_list`. The same records and filters power `/directory`. Use `place` for an exact jurisdiction and `q` for a broad keyword search. The `filingPortals` list links to external state publishers separately from imported records. Each item carries `photo` (a freely licensed Wikipedia lead photo with its licence, credit, file page and site-relative `url`) for state officeholders who have one, and null otherwise.

| Name@version | Class | Human control | Agent invocation |
|---|---|---|---|
| `people.search@1` | read | Search page, Compare's "Add a member", the address box (names) | `GET /api/v1/people.search`, MCP `people_search` |
| `people.get@1` | read | Profile page | `GET /api/v1/people.get`, MCP `people_get` |
| `people.portrait@1` | read (binary) | Member profile header image (`/people/<slug>/portrait`) | `GET /api/v1/people.portrait`, MCP `people_portrait` (image block) |
| `people.glance@1` | read | Profile overview and its evidence links | `GET /api/v1/people.glance`, MCP `people_glance` |
| `districts.shape@1` | read | District locator map in the profile's Source records panel (`DistrictLocator`; reusable by other pages) | `GET /api/v1/districts.shape?slug=mike-collins-c001129` (member) or `?state=GA&district=10` (place), MCP `districts_shape` |
| `explainers.list@1` | read | Methodology definitions and profile explanations | `GET /api/v1/explainers.list`, MCP `explainers_list` |
| `people.compare@1` | read | Compare page | `GET /api/v1/people.compare`, MCP `people_compare` |
| `explore.table@1` | read | Explore table (sort/filter/paginate; scope current by default, or all incl. former members) | `GET /api/v1/explore.table`, MCP `explore_table` |
| `explore.facets@1` | read | Explore filter options (states, parties, chambers, scope counts, per-field data coverage) | `GET /api/v1/explore.facets`, MCP `explore_facets` |
| `races.list@1` | read | Races index (`/races`), the race line on profiles | `GET /api/v1/races.list`, MCP `races_list` |
| `races.get@1` | read | Race page (`/races/<cycle>/<seat>`) | `GET /api/v1/races.get`, MCP `races_get` |
| `money.summary@1` | read | Profile → Money | `GET /api/v1/money.summary`, MCP `money_summary` |
| `votes.list@1` | read | Profile → Votes, Policy page (roll calls with "How each party voted") | `GET /api/v1/votes.list`, MCP `votes_list` |
| `votes.search@1` | read | Search page → Bills, resolutions and nominees | `GET /api/v1/votes.search`, MCP `votes_search` |
| `votes.shared@1` | read | State page → How often the two senators voted alike, share card, CSV | `GET /api/v1/votes.shared`, MCP `votes_shared` |
| `states.get@1` | read | State and district pages (who represents a place) | `GET /api/v1/states.get`, MCP `states_get` |
| `states.pairs@1` | read | Home (the leading finding and the state squares) | `GET /api/v1/states.pairs`, MCP `states_pairs` |
| `votes.record@1` | read | Profile → the leading finding and "Votes against most of their party" | `GET /api/v1/votes.record`, MCP `votes_record` |
| `votes.attendance@1` | read | Profile → Votes → Attendance by month (strip and table) | `GET /api/v1/votes.attendance`, MCP `votes_attendance` |
| `chamber.composition@1` | read | Home → Who serves now (House and Senate seat chart) | `GET /api/v1/chamber.composition`, MCP `chamber_composition` |
| `scores.list@1` | read | Profile → Scores | `GET /api/v1/scores.list`, MCP `scores_list` |
| `promises.list@1` | read | Profile → Promises | `GET /api/v1/promises.list`, MCP `promises_list` |
| `policy.areas@1` | read | Policy nav | `GET /api/v1/policy.areas`, MCP `policy_areas` |
| `frameworks.list@1` | read | Frameworks page | `GET /api/v1/frameworks.list`, MCP `frameworks_list` |
| `frameworks.evaluate@1` | read (pure compute) | Frameworks builder | `POST /api/v1/frameworks.evaluate`, MCP `frameworks_evaluate` |
| `sources.status@1` | read | Sources page, footer freshness | `GET /api/v1/sources.status`, MCP `sources_status` |
| `ingest.run@1` | write (operator) | `pnpm ingest <source>` | Same CLI; not exposed on public API/MCP |
| `curated.validate@1` | read | `pnpm curate:validate` | Same CLI |
| `ops.backup@1` | write (operator) | `pnpm exec tsx scripts/backup/cli.ts backup` | Same trusted-machine CLI |
| `ops.restore@1` | write (operator; preview default) | Backup CLI `restore --manifest <key> --target-database <name>`, then reviewed `--execute` | Same CLI, never public |
| `ops.retention@1` | write (operator; preview default) | Backup CLI `retention`, then reviewed `--execute` | Same CLI, authenticated archive keys only |
| `ops.raw.archive@1` | write (operator) | `pnpm exec tsx scripts/backup/raw.ts backup` | Same CLI, explicit persistent root |
| `ops.raw.restore@1` | write (operator; preview default) | Raw archive CLI `restore` into a new directory | Same CLI, never overwrite an existing target |
| `ops.monitor@1` | local draft | `pnpm exec tsx scripts/monitor/cli.ts` | Same CLI; incident JSON/digest, no issue send |

### Vote visuals (2026-10-20)

All three visuals read existing data only (no schema change); their numbers come from
these capabilities, so the page, `/api/v1` and MCP return the same values.

- **`votes.list@1` `byParty`** (extended, not a new capability). One row per party actually
  present in the roll call, each with yea / nay / present / not voting. Party = the member's
  party on their term at the vote date, from the one resolver `voteTimeTerm` that
  `frameworks.evaluate` also uses (DECISIONS A98). Only terms in the roll call's chamber are
  eligible: the term covering the vote date (end date exclusive; latest start, then highest
  id on overlap), else one whose recorded end is at most 2 days before the vote (a recorded
  last day can precede the member's last recorded vote by a day). A vote with no eligible term
  is unattributed: `Unknown`, listed last and labelled "Party not on file at the vote date". Rows are alphabetical by party name (no ideological or size order) and always
  sum to `tally` (tested, including overlapping terms). There is no `rollcalls.get` and no
  roll-call page here; another stream owns those.
- **`votes.attendance@1`** `{slug, congress?}` -> `months[]` of `{month, status, rollcallsHeld,
  eligible, missed, present, voted}`, `totals`, `chambers`, `throughMonth`, `definition`,
  `provenance`. `congress` defaults to the one behind `person_card` (`votesCongress`, below);
  `congresses[]` lists the others on file, and the one the member sits in now with 0 when it has none. **Eligible** = the member's recorded positions in the Congress (yea,
  nay, present, not voting); **missed** = `not_voting`; **present** is separate and not missed.
  Totals equal `votesEligible` and `missedVoteRate` on `people.get` / `explore.table` (tested
  for every seeded member). Month status: `served` (any position on file), `no_votes_held`
  (serving, none held in the member's chamber), `not_yet_serving`, `no_longer_serving`,
  `not_serving` (gap), `no_record` (votes held while serving, none on file). Months run from
  January of the Congress's first year to the last month with a roll call on file.
- **`chamber.composition@1`** `{}` -> per chamber `seats` (435 / 100, fixed by law),
  `members` (voting, currently serving), `voting[]` and `nonVoting` (`total`, `parties[]`,
  `jurisdictions[]`), `vacancies` (seats minus voting members; `null` when fewer than 90% of
  the seats have a member on file, because that is a partial load and not vacancies), `asOf`,
  `provenance` (most recently loaded current term) and `definition`. Current means the
  member's latest term covers `asOf` (the same rule as the Explore `current` scope); the
  party is the party on that term. Delegates (AS, DC, GU, MP, VI) and Puerto Rico's Resident
  Commissioner are counted in `nonVoting`, never in the 435. Party order everywhere:
  Democrat, Independent, Republican (alphabetical among themselves), then every other party
  alphabetically by name; not by size and not by ideology.

All three are anonymous public reads with strict schemas, no writes, no approval step and no
idempotency key (gates 1-4 apply; gates 5-7 do not, there is no user data or external effect).

### Search and what a vote was on (2026-12-24)

- **`people.search@1` `q`** matches a name as typed (whole words or their start), by nickname or by
  initials. If nobody fits, it returns the nearest spellings with `closeMatch: true` (DECISIONS
  A122).
- **`votes.search@1`** `{q?, congress?}` -> one item per bill, resolution or nominee with a roll
  call, bills and resolutions before nominees, each by latest vote: `title`, `otherTitles`, `bill`,
  `policyArea`, `rollcalls` (how many) and `latest`. Every word but the common ones ("bill", "act") must start a word of the titles or the
  policy area; "HR 1" finds the bill with that number, not one that mentions it; beside other words, a number in
  the title fits too. A `q` without a letter or digit finds nothing. Votes on nothing with a name,
  such as to adjourn, are left out.
- **`votes.list@1`** items carry `description` (the source's words for what was voted on) and
  `officialUrl`. `nominations` is `include` (default), `exclude` or `only`: Senate votes on nominees
  (A124).
- **`explore.facets@1` `curated`** counts the promises, platform positions, scorecard scores and
  frameworks on file for anyone; 0 means the site does not show the feature yet (A125).

All are anonymous public reads with strict schemas and no writes.

### Which Congress, and who has a rate (2026-12-23)

Two Congresses are on file (DECISIONS A113). `votes.record`, `votes.shared`, `votes.attendance`,
`states.pairs`, `people.compare` and every member row summarise **one**, and say which in
`congress` / `votesCongress`: the latest in which each chamber has held 100 roll calls, else the
nearest one the member or pair voted in (A114). `explore.facets` `votes` gives the default and the
Congress now seated. `congress` in the input asks for another. `votes.list` still lists every roll call.

Member rows carry `votesHeld`, `votesEligible`, `votesMissed` and `missedRateStatus`.
`missedVoteRate` is null unless the status is `rated`: `few` is under 100 roll calls, `partial` means
the source lists a position on under 95% of those held while the member served (delegates, the
Speaker), `none` means no votes on file (A115). Nulls sort last.

`chamber.composition` `awaitingRoster` names a Congress that has opened but whose members the source
does not list yet; `asOf` is then the last day of the one before (A116).

### The member finding (2026-12-21)

`votes.record` takes a member slug and returns, for each yes or no vote in one Congress, the
side most of their party took in the same chamber, and `compared` and `withParty` totals. It
uses the same vote-date party as `votes.list` `byParty`. Ties within the party are left out.
An independent is not compared with a party; the profile then leads with the number of votes
cast. The API leaves the wording to the page, so nothing calls a member loyal or disloyal.
Anonymous public read, strict schema, no writes.

### Races (2026-10-20)

`races.list` and `races.get` (DECISIONS A21 amendment, A86-A95) read the FEC candidate
master. `races.list` input: `cycle` (default: latest cycle with registrations), `chamber`,
`state`, `person` (seats that member is registered in or holding the term that is up);
output: `notice` (registration is not a ballot), per seat `seat {key, chamber, state, district}`, `seatUp`, `incumbents` (slug, name,
party, `termEnd`), `registrations`, `activeCandidates` (FEC status C),
`candidatesWithMoneyReports`, `unplaced` (registrations that belong to no seat, as filed: a district that does not exist, none filed where there are several, a Senate row where nobody sits), plus `totals` (including those without a report and `unplacedRegistrations`) and
`sources` provenance (candidates, money reports, outside spending, terms). Seats are placed by DECISIONS A93; single-seat states put every House row at large. `races.get`
input: `seat` (`ga-senate`, `ga-10`, `ak-al`), `cycle`, `sort` (`name` default, or
`receipts`, opt-in); output: counts, and for every registered candidate `displayName`,
`nameAsFiled`, `person` (slug when matched), party code and name, FEC incumbency and
status codes with labels, `registration` (cn provenance), `money` (receipts, cash on hand as filed, coverage end, provenance;
`null` = no report), `outsideSpending` (support, oppose, count), the fec.gov URL and the duplicate links `alsoRegisteredFor`, `sharedCommitteeWith`, `sameNameAsFiledAs`; `displayName` and `nameAsFiled` are null when the FEC row has no name. `cycle` must be an even year.
Seats are never ranked by money; candidates are alphabetical unless the caller asks. Both
are anonymous public reads with strict schemas and no writes. The web race pages use the
same two capabilities with the same inputs.

**House winners (2026-12-21, DECISIONS A111).** Both return `winner` per seat: `fullName`,
`party`, `electedOn`, `slug` (only when the person already has a member page) and
`alreadyInHouse`. `races.list` adds `houseResult`: `congress`, `publishedOn`, `sourceUrl`,
`votingSeats`, `winnersListed`, `byParty`, `notInHouseNow` and `provenance`. `houseResult` is
`null` when no list is loaded for that election. The source is the Clerk of the House's
unofficial list of members-elect, so it covers the House only. A Senate seat, or a House seat
missing from the list, has `winner: null`; the pages say "not listed", never "lost" or "no
winner".

`frameworks.evaluate` is stateless: the framework spec travels in the request
(or URL for the UI), so no stored user data exists.

### Find by address and the state page (2026-12-21)

The address box on Home takes a street address, a ZIP code or a state and opens
`/district/<state>-<district>` or `/state/<code>`. The server has no part in it
(DECISIONS A108):

- **ZIP code or state**: looked up in the browser, in
  `public/zip-districts-by-prefix.txt` (Census relationship file, written by
  `scripts/zip-districts.ts`), which the page downloads whole. Each line is a district and its
  codes grouped by their first three digits: `546:01,03` is 54601 and 54603. A ZIP in more than
  one district lists each one and asks for the street address. Rename the file if its format
  changes, so a page that is already open says the list did not load instead of misreading it.
- **Street address**: sent by the browser to the U.S. Census geocoder and nowhere else, from
  `public/address-lookup.html`, a sandboxed frame with its own content policy. The site never
  receives, stores or logs it, and it is never put in a page address. The line under the box
  says where it goes. The list and the lookup both name the 119th Congress and stop with a plain
  message once a newer Congress sits, until the file is made again.

`states.get` returns the senators and House members serving a state now. `votes.shared` takes
two member slugs and counts the roll calls where both voted yea or nay, and how many of those
they voted the same way; `definition` says so in words. `states.pairs` is the same count
for every state's two senators, in state order and never by size. All three are anonymous public
reads with strict schemas and no writes.

`people.glance` accepts a person slug and returns deterministic sentences, typed
facts, source provenance and drilldown links from the existing core capabilities.
Each section retains its own FEC cycle, filing date or Congress. It describes
campaign receipts rather than personal income, and never infers beliefs or motives
from donations or votes. Missing coverage remains explicit. `explainers.list`
returns the same definitions rendered on Methodology; these are editorial
definitions, not stored claims about a person. Both are anonymous public reads,
with strict schemas, no writes, no approval step and no idempotency key required.

`districts.shape` has two modes. **Member mode**, `{slug}`, is what the profile uses and
what an agent should use for "where is this member's seat": core checks the rules, so UI and
agents cannot disagree. A map is returned only for a **current** member; a Senator gets the
whole state; a House member gets their numbered district only when their current term began in
the Congress the boundaries are for (the 119th for the Census 2025 files: a term beginning
2027-01-03 or later is the 120th, so its district number is not drawn on 119th-Congress lines);
a House seat with no district number on record gets no map; at-large seats and delegates
(`district` 0) get the whole state. Everything else is `not_found`, with the reason in the
message. **Place mode**, `{state, district?}`, returns the map as of the boundary vintage with
no member checks. Both return the state outline and, for a numbered district, that district as
SVG path data in one shared `viewBox` (`width`, `height`), `scope` (`district` or `state`), the
accessible `description` the UI uses as the map's name, `congress`, the boundary `vintage`,
`publisher`, `asOf` date, a `caveat` saying what the vintage does not show, `provenance` (the
drawn shape) and `stateProvenance` (the outline). Path data is validated (`M`, `L`, `l`, `Z`, digits,
dots, minus, spaces; at most 60,000 characters) when written and again in the output schema.
Omit `district` (a Senate seat) or pass `0` (an at-large seat or a delegate) for the whole
state; `districtPath` is then `null`; `0` is `not_found` for a state that has numbered districts. A state or district without a
shape, such as American Samoa or the Northern Mariana Islands, or any state before the
`census-boundaries` source has run, is `not_found` and the profile draws no map. The shapes are
the 119th Congress lines as the states provided them by 2024-05-31; they are not later
redistricting (DECISIONS A75, DATA_SOURCES section 8). Anonymous public read: strict input, no
write, no approval step, no idempotency key. Human and agent callers get the same payload; the
UI draws it with `DistrictLocator`, an agent reads the same paths, description and dates.

`people.get` also states the member's official portrait facts (`portrait`, or `null`), and
`people.portrait` returns the image itself. Both are anonymous public reads over files our own
ingest stored (`member-photos`, DECISIONS A81): no write, no approval, no idempotency key. The
image is a binary capability: HTTP sends it as `image/jpeg` with an ETag equal to its sha256,
MCP as an image block; the web route `/people/<slug>/portrait` forwards to the same
handler. Portraits appear on member records only, never on race pages (DESIGN.md "Portraits").

Operator backup, restore, retention and monitor commands are documented in
[DEPLOY_RENDER.md](DEPLOY_RENDER.md). They are trusted-machine CLI capabilities;
they are never registered as public HTTP or MCP tools. Their previews and receipts
do not authenticate an operator or grant permission to send an alert or provision
a service. Curated proposals outside `data/curated` are not loaded.

## Write semantics (`ingest.run@1`)

- Input: `{ source, scope (cycle|congress|all), snapshotPath?, forceReplay? }`;
  idempotency = `(source, adapterVersion, snapshotChecksum)`.
- Same key as the current generation (the latest successful run of that scope, a forced
  replay included) → returns that `ingest_run` (`deduplicated: true`, no second load), so
  a retry after a lost response is safe. Same key but superseded by a later run → refused
  (`failed`, `snapshot_superseded: ...`) unless `forceReplay`, which always loads it as a
  new run whose `replayOf` names the key's earliest run (DECISIONS A54). Same source running → refused with
  `conflict: run_in_progress` (advisory lock).
- Receipt = the `ingest_run` row: actor (`operator`), operation, target source and
  scope, counts, checksum, before/after read-model refresh time, outcome
  (`succeeded` / `failed` / `cancelled`), error, `note` (e.g. an overridden shrink guard),
  `replayOf`.
- Atomicity (DECISIONS A50): load, shrink guard, refresh of both read models and the
  `succeeded` receipt are one transaction. Any failure, cancellation (SIGINT or the run
  deadline, A52) or process loss before its commit rolls back every fact, both read models
  and the counts; the receipt says `failed` or `cancelled` (a dead process leaves `running`,
  later marked failed as abandoned). There are no partially committed batches; a rerun
  starts from the previous state. Written before the transaction: the source metadata row
  and the `running` receipt with its checksum.
- `sources.status@1` keeps its v1 status values: a `cancelled` run is reported as `failed`
  with an error starting `cancelled:`.

## Seven-gate evidence plan

| Gate | Read capabilities | `ingest.run` | Curated data |
|---|---|---|---|
| Shared capabilities | Test: UI loader, API route and MCP tool return equal payloads for the same input | CLI is the single entry | Loader and validator share schemas |
| Shared state | API and UI read the same `person_card`; test after re-ingest | Run visible in `sources.status` from UI, API, MCP | Merged YAML visible in all adapters after load |
| Scoped authority | Public reads only; MCP/API expose no write tool (test) | Requires DB credentials (operator only) | Human-only merge; agents cannot approve |
| Human usability | Keyboard nav, AI-free, readable errors (Playwright + axe) | CLI help + clear errors | Validator messages name file:line |
| Visible supervision | N/A — no delegated actions on reads | Run ledger shows running/failed/succeeded | PR diff is the proposal |
| Safe recovery | N/A — no effects | Idempotency + lock tests | Git revert |
| Receipts | N/A — no effects | `ingest_run` row tests | Git history |
