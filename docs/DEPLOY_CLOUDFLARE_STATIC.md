# The public site on Cloudflare Pages

The public snapshot, with every page saved as a file. Page views of static files are free and
unlimited, so crawler traffic does not use up a quota. This is the main public copy, at
<https://tabulist-by-hatch.pages.dev>. The Vercel deployment (docs/DEPLOY_VERCEL.md) is retired.
Each upload needs the owner's approval.

## Build and deploy

```sh
pnpm static:build   # snapshot build with full ingest, then the export to apps/web/dist
cd apps/web/static-copy
npx wrangler@4.176.0 pages deploy --branch main
```

`apps/web/static-copy/wrangler.jsonc` names the Pages project and the folder to upload.

Before the upload, compare the votes in the new copy with the House's and Senate's own files
([what it checks](INGEST.md#votes-changed-after-the-roll-call)). Serve the copy from
`apps/web/static-copy` with `npx wrangler@4.176.0 pages dev --ip 127.0.0.1 --port 8788`, then run this
from the repository root. Upload only when it exits with 0. The daily refresh below does not run it yet.

```sh
python -B scripts/official-votes/check.py data/raw/official-votes --site http://127.0.0.1:8788
```

It checks both Congresses the site publishes. Two cases in January 2027 need more, and the same two years
later:

- **The new Congress has no votes in Voteview yet.** A new build then shows only the 119th Congress
  (DECISIONS A113), so add `--congress 119`. Without it the check fails, because the 120th is not there.
- **The new build shows the 120th, but only one chamber has voted.** Add `--no-votes-yet senate` (or
  `house`), after checking on that chamber's site that it is so.

## The Senate comparison

`/senate/` and its New York workbook are two finished files in `apps/web/public/senate`, copied into
every export and listed in the sitemap. They cover the 119th Congress through December 20, 2026, and a
refresh does not change them. When a vote is added to `CHANGED_VOTES`, correct both files too:
`apps/web/test/senate-reader.test.ts` fails until the page shows it.

## Search engines and page counts

Search engines may list the site (DECISIONS A117). `scripts/static/head.ts` gives each page its one
address; filtered pages and former members with no votes or money on file say `noindex`, and
`/sitemap.xml` lists the rest. To have Google read it sooner, the owner adds the site in Google
Search Console and submits `/sitemap.xml`.

Page views are not counted until the owner switches it on: Cloudflare dashboard > Workers & Pages >
tabulist-by-hatch > Metrics > Web Analytics > Enable, then upload again. The security policy already
allows it (A118).

For a local check, pack an already loaded database instead of ingesting again:

```sh
NEXT_PUBLIC_CIVIC_LEDGER_STATIC=1 pnpm snapshot:build --static --from-db .pglite/live
pnpm exec tsx scripts/static/build.ts
cd apps/web/static-copy && npx wrangler@4.176.0 pages dev
```

`STATIC_SERVERS` sets how many copies of the app render at once (default 2; the refresh workflow
uses 4, one per core). Each needs about 2.5 GB of memory at the start. `STATIC_PROFILE_LIMIT=0`
saves current members' profiles only. `STATIC_RESUME=1` keeps what an interrupted export already
saved. `NEXT_PUBLIC_SITE_URL` changes the address printed on the Connect page and in the agent card.

## How it works

| Part | How it is served |
|---|---|
| Home, profiles, races, policy areas, sources, methodology, and frameworks once one is published | HTML saved from the running snapshot build, with the framework scripts removed |
| Explore, Compare, Search, State and local, PACs and parties, Campaign payments | The same page components, run in the browser (`apps/web/static-copy/client.tsx`) |
| Filtered Races, Policy and Frameworks addresses | One saved file each; `static-copy/worker.ts` maps the query string to it |
| `/api/v1/*`, `/mcp`, `/a2a` | `static-copy/connector`, from the files in `/data/v1/` |
| `/data/v1/*`, `/llms.txt`, `/.well-known/agent-card.json`, `/api/v1/openapi.json` | Saved files, open to any origin |
| Portraits | Saved files |
| Browser code | `/_static/chunks/*` is named after its content and kept by browsers for a year; the other `/_static/` files are checked on every visit |
| A comparison carried to a profile | `static-copy/profile.js` updates the compare button |
| Profile votes by policy area, Congress and older pages, money by election cycle | `static-copy/profile-sections.tsx` redraws the section from `/data/v1/` |

Code runs only for `/races`, `/races/*`, `/policy/*` and `/frameworks`, plus `/api/v1/*`, `/mcp` and
`/a2a` once they are open.
Those requests count against the free plan's 100,000 a day, which every Worker on the Cloudflare
account shares. Everything else is a plain file.

State and local reads one saved list from `/data/v1/local/` for its first view, for one state and
kind, and for officeholders everywhere (`static-copy/directory.ts`). Any other filter loads the
whole search engine and its records, about 2.7 MB.

## File limit

Cloudflare's free plan takes 20,000 files a site and 25 MiB a file. `scripts/static/file-room.ts`
holds both numbers and guards them twice:

- **Over 20,000:** the export fails, so nothing is uploaded and the copy online stays.
- **Over 18,000:** the last step of the daily refresh fails after the new copy is up. The site keeps
  updating, and GitHub reports the failed run. A trial run fails the same way, so run one before
  merging a change that saves more files.

Every export prints the count and what the files are. The copy built on 2026-12-22 had 16,942 files,
so there was room for 3,058 more.

A second Congress adds about one record file per member who served only in the older one (82 for the
118th and 119th). They have a page already. Vote records are shared files:
`/data/v1/votes.txt` was 1.6 MB for 1,739 roll calls.

Most files are pages of former members, one each since 1789, so one more file per member would not
fit. Put new per-member data in shared files, as `/data/v1/former/` does. If room runs short, start
with the filtered pages: without a saved file, the worker shows the unfiltered page and says so.

## API, MCP and A2A

**Closed for now** (owner, 2026-12-21). Every call would use the daily quota that other sites on the
same Cloudflare account need. While closed, the three addresses return 404, and `/connect`, the
agent card and the OpenAPI file are not published. The `/data/v1/` files stay, because they cost no
quota: `/data` and `/llms.txt` describe them (A121). To open it, build with
`NEXT_PUBLIC_TABULIST_API=1`, or set the repository variable `TABULIST_API` to `1` for the daily
refresh.

`scripts/static/connector-data.ts` saves real capability outputs to `/data/v1/`, and
`static-copy/connector/lookup.ts` answers from them. The three endpoints are thin adapters over that
one lookup, and `apps/web/test/static-connector.test.ts` compares its answers with the database's.
The free plan allows about 10 ms of CPU per request, so an answer reads a few files, and the worker
keeps the largest ones in memory between requests.

- **MCP** (`/mcp`): Streamable HTTP without sessions. It speaks the 2026-07-28 revision and the
  earlier ones that open with `initialize`. `/connect` has the steps for each app.
- **A2A** (`/a2a`): version 1.0 over JSON-RPC. No language model answers it: a data part names a
  skill and its input, and a text part is matched against members' names.
- **JSON** (`/api/v1/<operation>`): the same names and shapes as the live API.

Operations with nothing to read are left out: frameworks, street addresses, district shapes,
payments and portraits, and promises while none are on file. `directory.list` needs a state and
leaves out filing indexes and past elections. `explore.table` covers current members. Lists return
fewer rows by default than the live API, and `directory.list` leaves out `states` and
`filingCounts`. Asking for votes, scores or money of a former member with none on file, or for an
election cycle with no totals, returns `not_found` with a reason instead of an empty answer.

## What the static copy leaves out

| Feature | In the static copy |
|---|---|
| Federal contribution search (Campaign payments, "FEC") | Not offered; the page opens on Washington's records and links to FEC.gov |
| `address.lookup` (Campaign payments, API) | Not shown. The address box on Home works: the browser asks the Census geocoder itself (DECISIONS A108) |
| State officeholder photos | Not shown; the page says so |
| Building or editing a framework, and filtering its members | Not shown |

Restoring any of these needs a server or a data service.

## Refreshing the data

Run the commands above again, or let `.github/workflows/refresh-site.yml` do it every day at 10:17
UTC. It builds from the official sources on a GitHub runner, serves the new copy there and checks it
(`scripts/static/check.ts`), uploads it to Cloudflare Pages and runs the same checks on the live site.
One of them compares the load date, so a site that still serves the old copy fails the run. A failed
build uploads nothing. It is off until the owner:

1. Creates a Cloudflare API token with one permission, Account > Cloudflare Pages > Edit.
2. Adds the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and the variable
   `CIVIC_SNAPSHOT_REFRESH` = `true`.

**Trial run.** Actions > Refresh the public site > Run workflow, with "Upload" left off, does
everything except the upload. It needs no secret and works from any branch:
`gh workflow run refresh-site.yml --ref <branch>`.

Who counts as a current member is fixed when the copy is built, so an older archive cannot be exported
long after January 3: it would show almost nobody in office. A new build works from January 3 itself
(DECISIONS A113, A116).
