# Changelog

All notable changes are recorded here. The project follows [Semantic Versioning](https://semver.org/)
and the format of [Keep a Changelog](https://keepachangelog.com/). No release has been
tagged; the first tag waits for the production-readiness gate and owner approval
(DECISIONS A48). Versions in the `package.json` files stay `0.0.0` until then.

## [0.1.0-unreleased]

### Added

- How did my members vote? (`/congress`): pick your members by ZIP code or by state and district, and
  see how each voted on every recorded vote. The browser can remember them. No account is needed, and
  the ZIP code never leaves the device.
- Every roll call and every bill with a recorded vote has its own address to share. Home, search and
  member pages link to them.
- This week in Congress, and a quiz that compares your answers on up to ten real votes with how your
  members voted. It shows each answer behind the count.
- Campaign payments can be filtered by payer, recipient, category, amount and corrections, and sorted
  by date or amount. The page says what each source covers and leaves out, and links to the filing
  indexes of Madison, Phoenix and Portland.
- Search (`/search`) for members, states, districts and bills in one box, on every page. It forgives
  spelling, accents and nicknames ("bernie sandars"), knows initials ("AOC"), and finds a bill by a
  word of its title or its number ("Farm bill", "HR 1"). Also `votes.search` and a better
  `people.search` for the API and MCP.
- Fixed: three Senate votes were shown as first cast, although the senators had them changed. They now
  match the Senate's own record, and each vote's page says what changed. The agreement figures for
  California, Colorado and Maryland move by one vote.
- The comparison of each state's two senators (`/senate/`) and its New York workbook are part of every
  build. Before, they were added by hand and a data refresh would have removed them.
- Fixed: search finds a bill by a title that names another bill's number, and by a title that starts
  with a number or a year ("21st Century…", "2026 appropriations"). A search for only
  punctuation finds nothing instead of everything.
- Fixed: `address.lookup` answers for the District of Columbia. The address box no longer stays on
  "Looking…" when a download breaks off.
- The address box takes a member's name and opens their page.
- Fixed: an address that starts with a flat, a post office box or a letter, typed in the search box,
  no longer ends up in the page address. "Not an address? Search for it" is there for the rest.
- Every vote says what it was on where the source does: a nominee and the post, or what a Senate
  amendment would do. Each links to the House or Senate's own page for it.
- A senator's votes on nominees are one line with the count and the latest, and a link to them all.
- Campaign payments on the public site opens on records it can show, and links to FEC.gov for the
  federal ones.
- Scorecards, promises, platforms and frameworks are not mentioned until one is on file.
- The home page chart of how often a state's senators agree spreads out the crowded top row.
- A page that does not exist offers the search box and where to go next. Methodology on a phone and
  Sources open with a menu of what is on them.
- Pages print in light colours, without menus, buttons or forms.
- A member's GovTrack, OpenSecrets and Wikidata numbers are links.
- Fixed: "See the latest ones" led nowhere for a member with no such votes, and a page number far out
  of range could end in an error on policy pages.
- Phone number, Washington office, website and contact form for members in office, on their page and
  on state and district pages.
- Download the records (`/data`): every current member as a spreadsheet, and the files behind the
  pages. `/llms.txt` leads AI assistants to the same files.
- A link on every page to report a mistake, with the page filled in.
- Search engines may list the site, from a sitemap of the pages worth finding. Cloudflare's
  cookie-free page counter is allowed and stays off until the owner switches it on.
- Explore loads the members in office first, not everyone since 1789.
- State and local opens in a moment on the public site: it reads the list asked for, not all records.
- Two Congresses side by side: the site keeps the votes, bills and campaign money of the Congress
  before the one in office. A member's Votes section switches between them, findings and rates name
  the one they count, and members who left keep their record.
- The daily build works on the day a new Congress opens instead of stopping, and refuses to publish
  if the previous Congress's history is missing.
- No missed-vote rate where the record cannot support one: non-voting delegates no longer top the
  list of missed votes, and the Speaker's record says how many roll calls carry no entry instead of
  showing 0%.
- Find your members by address: type a street address, ZIP code or state on the home page and get
  your two senators and House member on one page. The address goes from your browser to the U.S.
  Census Bureau only.
- State and district pages, each led by how often the state's two senators voted alike, with every
  vote behind the number, a CSV and a share card.
- Member pages open with how often the member voted against most of their party, with those votes
  listed. Record ids and academic scores moved to the end of the page.
- Races says who won each House seat, from the Clerk of the House's unofficial list, and how the
  House splits by party as elected. Senate winners are not shown yet.
- Compare opens with pairs to look at, Explore fits more members on a phone screen, and State and
  local opens on a state chooser.
- The public site is a static copy of the snapshot on Cloudflare Pages (`pnpm static:build`,
  [DEPLOY_CLOUDFLARE_STATIC.md](docs/DEPLOY_CLOUDFLARE_STATIC.md)), so page views use no quota.
  `refresh-site.yml` can rebuild and upload it daily once the owner adds a Cloudflare token.
  A run started by hand builds and checks a copy without uploading it. The refresh warns at 18,000
  files and never uploads more than 20,000, the free plan's limit.
- A public API, a hosted MCP server and an A2A agent for that site (`/api/v1`, `/mcp`, `/a2a`),
  answered from saved records with no account or key. `/connect` has the steps for Claude, ChatGPT
  and other apps; `/llms.txt` and `/api/v1/openapi.json` describe the rest. All of it is closed
  until the owner opens it with `NEXT_PUBLIC_TABULIST_API=1`.
- Tab icons and link previews.
- The snapshot build collects database statistics, which makes member profiles render far faster.

- Member photos beside names in lists: the Explore table and phone cards, the Home "Congress at a
  glance" table and Compare headers show each member's official portrait at list size, or the
  same empty frame when none is on file. Member rows (`explore.table`, `people.get` `card`,
  `people.compare`) carry `portraitUrl`. Race pages still show no photos.
- Easier navigation on a member record: each summary figure links to the section that explains
  it, a "Jump to" list ends the header on wide screens, and the Source records panel folds below
  1024px so the section links follow the header. "State and local" joins the main navigation,
  which takes its own masthead row from 1024px.
- State officeholder photos in the state and local directory: a freely licensed Wikipedia lead
  photo for 3,320 officeholders, matched through the article their Open States record links, with
  the author, licence and file page beside it (`directory.list` `photo`). Photos are served from
  the site, so readers' browsers do not contact Wikimedia. `scripts/finance/wiki_photos.py`
  collects a reviewed edition ([docs/wiki-photos.md](docs/wiki-photos.md)).
- The state and local directory opens on a list of states; choosing one lists its officials.
- Public snapshot build (D6, A101): `pnpm snapshot:build` loads every source with
  `pnpm ingest all` at build time, refuses to publish a failed or implausibly small load, packs
  the database as one 75.6 MiB archive (`apps/web/bundle-db.tar.gz` plus a checksummed
  manifest) and builds the web app with a "Public beta." banner and the load date. The server
  loads the archive into memory and reads only an archive of its build's kind. Vercel now builds
  the snapshot (`apps/web/vercel.json`); `refresh-site.yml` rebuilds it daily once the owner adds
  a Deploy Hook. `pnpm snapshot:build --from-db <dir>` packs an already loaded database.
- Public demo build (A100): `pnpm demo:build` loads the fictional dev seed and builds the web
  app with a compiled-in demo flag; every page shows a "Demo data, not real officeholders"
  banner, pages no longer link invented identifiers to real record pages, member images are
  labelled as generated placeholders, responses carry
  `x-civic-ledger-data: fictional-demo`, and database URLs are refused. Vercel settings in
  [DEPLOY_VERCEL.md](docs/DEPLOY_VERCEL.md).
- MIT license for the code; source data keeps each source's own terms.
- Hosted dev environment preparation (D5, A99): `render.dev.yaml` (private dev web and
  database, separate names from production), [RENDER_DEV.md](docs/RENDER_DEV.md) with the
  environment-variable list, owner steps, restore drill and alert test; an optional
  `SITE_ACCESS=private` HTTP Basic gate with noindex that keeps the health probes open;
  monitor credentials for a private site; Blueprint invariant tests for both Blueprints.
- Official member portraits (A81-A85): ingest source `member-photos` (public-domain GPO Member
  Guide photos via unitedstates/images, self-hosted in `person_portrait`, migration 0007),
  `people.portrait@1` (binary public read; file over HTTP, image block over MCP),
  `portrait` facts on `people.get`, `/people/<slug>/portrait`, and a 4:5 portrait or a neutral
  tile in the member record header. Member records only; never on race pages.
- Races: `candidate` table (migration 0008, `fec-bulk@3`), `races.list` / `races.get`
  capabilities (API and MCP), `/races` and `/races/<cycle>/<seat>` pages, a race line on
  member profiles and a Races nav link (DECISIONS A21 amendment, A86-A95).
- Monorepo: `packages/db` (Drizzle schema, forward-only SQL migrations, read-model
  materialized views), `packages/core` (the capability registry: 13 public read
  capabilities plus the operator-only `ingest.run` and `curated.validate`),
  `packages/ingest` (adapters for congress-legislators, Voteview, FEC bulk, GovInfo
  BILLSTATUS and git-reviewed curated YAML), `packages/mcp` (stdio MCP server) and
  `apps/web` (Next 16 UI, `/api/v1` JSON API with OpenAPI, health).
- Ingest runtime: per-source advisory lock, `ingest_run` ledger, snapshot checksum
  dedupe, bounded retries with jitter, streaming parse.
- Ingest shrink guard: a load that would delete more than 10% of a source's rows, or
  load under half the last run's records, is rolled back and recorded `failed`;
  `--allow-shrink` overrides (A42).
- District locator map on current members' profiles: `census-boundaries` ingest source (Census 2025 cartographic boundary files, 119th Congress), `district_map` table (migration `0006`), public `districts.shape@1` read capability (API and MCP) and the reusable `DistrictLocator` component, with the boundary vintage and as-of date on every map (A75-A79).
- `GET /api/live` liveness probe separate from `/api/health` readiness (A47).
- Page rate limiting (300 per minute per client) next to the API limits (A43).
- `scripts/db/roles.sql`: read-only and ingest database roles, `DATABASE_URL_READONLY`
  for the web app, MCP server and report CLI (A44).
- Environment-configurable pool size and timeouts, with a separate longer statement
  timeout for ingest (A45).
- `pnpm test:pg`: the Postgres 17 suite (embedded server locally, service container in
  CI), and a CI job that runs it (A40).
- CI: dependency audit step and Dependabot configuration (A48).

### Changed

- The demo build ships the same archive format (`bundle-db.tar.gz`, manifest version 3) in place
  of the `demo-db` directory copied to the temp directory at startup. `createDb` takes
  `{ kind: 'pglite', archive }` to load a gzipped data-directory dump into memory.
- The dev-tree audit exception for picomatch (GHSA-fc5q-39xc-vjpf, A97) is removed: GitHub
  withdrew the advisory on 2026-11-18, and the exception's 2026-12-17 expiry would have failed CI.
- Production `render.yaml` health-checks `/api/live` (never rate limited), as the dev
  Blueprint does, instead of `/api/health`, whose rate-limit bucket outside traffic shares.
- The Postgres e2e fixture keeps the web process handle until the process has exited, and
  `close()` runs every cleanup step and then reports each failure instead of swallowing them.
- The GitHub repository is now `Zacharon/tabulist` (owner, 2026-12-14); README links, the
  Render dev runbook and D4 point at the new name. The old URL redirects.
- `scripts/backup/cli.ts restore --report` writes the report when the integrity comparison
  fails, then exits non-zero; before, the failure threw first and no report was written. The
  mismatch summary prints first, and if the report cannot be written the error names both
  failures. A scratch-cleanup error no longer replaces a failed restore's own error.
- Product name is now Tabulist (D4). Page titles, header and footer wordmark, error page,
  OpenAPI title, MCP instructions, private-site realm, methodology source names, the curated
  source name and the dev seed map publisher say Tabulist. Repository, package, database and
  infrastructure identifiers keep the `civic-ledger` codename.
- An ingest load is one transaction; a failed or refused run changes nothing (A41).
- In production the API and pages refuse traffic (503) unless `TRUSTED_PROXY_HEADER` is
  set or `RATE_LIMIT_SINGLE_BUCKET=1` acknowledges a single shared bucket (A43).
- `pg` pools report idle-connection errors instead of crashing the process (A45).

### Fixed

- A vote to elect a Speaker says what its Yea and Nay mean, and whether anyone won. Members call out a
  name, so a member who named someone else was shown only as "Nay", and the leader of a ballot nobody
  won as its result.
- The latest votes on the home page name the question put, such as a motion to suspend the rules. A bill
  that won a majority but lost such a motion was shown only as "Failed".
- On the public site, a member's filtered or older votes could sit beside the wrong roll calls for up to an
  hour after an update, when the browser held an old file and fetched a new one. Files read together are
  now checked with the server each time, and files that do not match show an error, not votes.
- Compare shows near spellings as a choice instead of adding someone who was not typed, says when a list
  is cut short, and names a member who is already chosen. Explore and the framework builder keep the
  spaces and quick edits you type. Member, race and framework pages no longer describe votes, charts,
  winners or registrations that are not there.
- The startup check of the read-only database login also refuses one that can write to a single
  column, or switch to a role that can write. It used to report such a login as verified.
  `pnpm ingest:report` now stops in production when the check cannot run, as the MCP server does.
- The API answers `400` instead of ignoring the sort when a list parameter has a name where its
  position belongs (`sort.column=state` for `sort.0.column=state`), and on the public site when
  Explore is sorted by a scorecard that is not on file. The A2A agent asks for a name when a
  message is blank instead of listing ten members, and reads every text part of a message.
- `pnpm ingest` and `pnpm ingest:report` without `--congress` stay on the Congress in office until
  January 3 in Washington. On January 1 and 2 of an odd year they picked the next one.
- Louisiana committee lists load again. The state's site switches to the coming year in December, and the
  collector now picks the requested year first.
- Ingest: a zip or file that breaks part-way through reading ends the run with a `failed` receipt that
  names the cause. The process used to exit and leave the run marked `running`.
- Ingest: when the raw copy of a download cannot be filed away, the staged files are removed, and an
  unchanged check still returns its receipt instead of `ingest_run N disappeared`.
- The operations monitor judges the database archive and the raw-snapshot archive separately, so a
  bad one no longer reports the other as missing.
- The restore preflight connection (the check that the target is empty) now has a 60 s
  statement timeout, a 30 s lock timeout and a 90 s client-side cap, so a hung target fails
  the restore instead of stalling it (readiness VC-011). The server limits are set on the
  session after connecting and the cap is passed with each query, so parameters in the target
  URL cannot lift them, and closing the connection is bounded at 10 s.
- Compare keeps its members while you browse: Explore and profiles carry the chosen members
  in the URL (`compare=`), a banner on Explore names them, and a profile offers "Add to
  comparison (n of 4)" or "Back to comparison" instead of always starting a new one. Before,
  each "Compare with others" restarted with one member, so a second or third member had to
  be typed in.
- The default Vitest suite runs on half the cores (`maxWorkers: '50%'`): with one worker per
  core, tests that spawn a child process with its own PGlite timed out under the full run.
- `cli-credentials.test.ts` gives the spawned MCP CLI 120 s instead of 30 s and reports a
  timeout as a start-up problem; under the full parallel suite a cold start was killed and
  read as `status: null`.
- Ingest: an ordinary retry right after a `--force-replay` returns the replay run
  (`deduplicated: true`) instead of refusing it as `snapshot_superseded`. Idempotency now
  compares the requested key with the latest successful run of the scope; `replayOf` still
  names the key's earliest run, and a truly superseded snapshot is still refused (A54,
  H3R2-01).
- Ingest: cancellation and the run deadline stop the FEC loader at the next statement of
  its staging, SQL dedupe, kept-page and sweep phases (`LoadContext.checkpoint`); before,
  an abort during pas2/IE post-processing still ran the remaining stats, page, write and
  cleanup statements before rolling back (A52, H3R2-02).
- Ingest: `INGEST_MAX_DOWNLOAD_BYTES` also applies to a cached copy reused on 304. A copy
  over the current cap is not revalidated (full fetch, streaming cap applies), and the
  cache integrity hash stops when the run is cancelled (A53, A65, H3R2-03).
- `packageManager` pins pnpm 11.13.1. pnpm marked 11.13.0 a broken release, and
  `pnpm/action-setup` refuses to install it, so every CI job failed at setup.
- The db CLIs and the web server agree on the default PGlite directory: both use
  `defaultPgliteDir()`, the workspace-root `.pglite/dev`. The CLIs used to resolve it
  against the working directory, so `migrate`/`seed` run from apps/web (as the Agent
  parity workflow does) filled `apps/web/.pglite/dev` while the server opened an empty
  root database and `/api/health` stayed 503.
- Documentation that over-claimed: cache invalidation by `revalidateTag` (there is none;
  freshness is time-based, A46), `GET /` as a liveness probe (A47), the stale CSP
  comment, and the agent-native evidence counts (13 capabilities, 39 parity tests).
- `pnpm test:pg` no longer prints `TypeError: done is not a function` from
  embedded-postgres after the summary (H3R2-05). The local server runs in a child process
  (`test-pg/embedded-server.ts`) that `global-setup.ts` starts and stops, so the
  package's exit hooks never run in the vitest process; a failing test still exits
  nonzero (A56).
- CI `secret-scan` scans the full git history. `gitleaks/gitleaks-action` limited push
  scans to the pushed first-parent range (8 commits, then 0); the job now runs the
  pinned, checksum-verified gitleaks 8.30.1 CLI (`gitleaks git --redact`) over every
  commit checkout fetched, with no license key or secret.
- Current-state documentation that contradicted the code or was stale: ARCHITECTURE said
  the read model refreshes after the commit (it refreshes inside the publication
  transaction, A50); AGENT_NATIVE_EVIDENCE still said ingest repairs were in progress and
  that there was no GitHub remote (gate statuses now follow the round-2 review, none
  upgraded); the OPERATIONS restore drill proposed `pnpm test` against a seeded copy as
  verification (replaced by assertions against the exact restored target; the drill has
  not been run); the byte-cap defaults comment claimed small-host headroom that was never
  measured (now an unmeasured proposal pending owner/host sizing, A53).
- Ingest: FEC cancellation now holds at every loader statement (A52, H3R3; residual of
  H3R2-02). An abort after a stage DROP still ran the stage CREATE, an abort after the
  first cycle-sweep DELETE still ran the other four, and the candidacy insert after the
  office upsert and the first statement of each savepoint callback (after the driver's
  SAVEPOINT) also ran without a check. The FEC loader now calls the run checkpoint
  before every statement it issues and at the start of every savepoint callback; tested
  after each of the fixture reload's 39 statement/savepoint boundaries on PGlite and
  Postgres, plus a lost lock (still `failed`).
- Docs: the OPERATIONS restore drill required `sources.status` and recorded capability
  answers to equal the pre-backup JSON. Regenerated `readModelRefreshedAt` / `refreshedAt`
  values always differ after a restore, and date-dependent "current" answers can. It now
  names the excluded volatile fields, compares date-dependent answers as of the record
  date or lists them as excluded, keeps exact checks for everything else, and reports
  strict-health freshness separately from content integrity (H3R3-01; still never run).
- Docs: OPERATIONS no longer says an app rollback "never changes a contract that
  clients saw": stable `/api/v1` paths are design intent; previous-app and previous-client
  compatibility is unverified (VC-055).
- A candidate in a state with one House seat is listed once when no seat is on file yet. Short amounts
  read $1M and $1B, never $1000K or $1000M, and "II", "III" and "IV" after a candidate's name keep
  their capitals.

### Security

- `pnpm audit --prod`: no known vulnerabilities (2026-10-16). One moderate advisory in
  the dev-only `drizzle-kit` tree is accepted and recorded in A48.
- vite (dev-only, through vitest) held at `^8.3.8` by a `pnpm-workspace.yaml` override
  (2026-11-24): GHSA-p4f5-76q4-ffq7 (critical, fixed in 8.3.7) and GHSA-rq7h-c2jc-7f22.
  `pnpm --filter @civic-ledger/web dev` now binds `next dev` to `127.0.0.1`.
