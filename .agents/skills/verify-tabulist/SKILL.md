---
name: verify-tabulist
description: "Prove a Tabulist change works in the built app, not only in unit tests. Use before each code commit and before reporting Tabulist work done. Uses fictional seed data on this computer. Never authorizes a push, merge or deploy."
---

# Verify Tabulist

Read `AGENTS.md` first. Work from the repository root with Node 24 and installed dependencies (`pnpm install --frozen-lockfile`).

## 1. Pick the checks from the files you changed

| Changed | Run |
|---|---|
| Anything in code | `pnpm check` (lint, typecheck, unit tests, build) |
| `packages/db`, SQL, or a query in `packages/core` | also `pnpm test:pg` and `pnpm db:seed` (fictional data. It refuses a Postgres `DATABASE_URL`: never override that) |
| Dependencies | also `pnpm audit --prod`, `pnpm audit --audit-level=high` and `pnpm exec tsx scripts/audit/cli.ts` (needs the network) |
| `apps/web` pages, components or styles | also the browser tests in step 2 |
| The Compare page | also `pnpm proof compare` |
| `packages/ingest` | `pnpm check`. Do not start a live ingest to verify a change |
| Docs only | check the links. Skip the rest |

`pnpm check` already builds the web app. For a quick first signal, run the nearest test file with `pnpm exec vitest run <file>`, or `pnpm check:changed` for this branch's changes. Neither replaces `pnpm check`. CI also runs a rollback suite: say it was left to CI.

## 2. Drive the built app

Browser tests use a production build and a throwaway database with fictional members.

```sh
pnpm --filter @civic-ledger/web exec next build
pnpm --filter @civic-ledger/web exec playwright test --project=desktop <spec name>
```

Pick the spec that covers the changed page from `apps/web/e2e/`. Always add `a11y` for a visible change. It does not scan `/`, `/policy/health` or most member profiles, so add `vote-visuals` when one of those changes. Run the whole suite with `pnpm --filter @civic-ledger/web test:e2e` when shared layout, navigation or data loading changed.

If ports 3300 and 3301 are taken by another worktree, set `E2E_PORT` and `E2E_SCALE_PORT` to free ports. Never stop a server you did not start.

If no spec covers the change, add one. For a visual change, also look at the page at 320, 390 and 1440 pixels wide and compare it with `docs/DESIGN.md`.

## 3. Check the product rules

A change to scores, facts, sorting or coverage must keep the neutrality rules in `docs/ARCHITECTURE.md`: no ideological default sort, every score names its source, every fact shows where it came from, and missing coverage is visible.

## 4. Report

Give the commit, each command with its exit code, and anything you did not run. A failing check means the work is not done. Do not update a golden file or loosen a test to make it pass unless the changed behavior was the goal.
