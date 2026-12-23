/**
 * Public snapshot build (docs/DEPLOY_VERCEL.md "Snapshot build"). Runs every ingest source
 * (Congress legislators, Voteview, FEC bulk, GovInfo BILLSTATUS, curated YAML, Census boundaries,
 * member portraits) from the official public sources into a fresh PGlite database, for the
 * Congress in office and the one before it (scope.ts), checks that every required load succeeded
 * and that the core tables are not implausibly small (floors.ts), keeps the standard 225x275 portraits only, compacts and packs the database
 * as `apps/web/bundle-db.tar.gz` with a manifest that says `snapshot`, then runs `next build`
 * with `NEXT_PUBLIC_CIVIC_LEDGER_SNAPSHOT=1` and the load time compiled in. The server loads
 * the archive into memory and never reads a database URL; the build holds no credentials,
 * because every source is public and needs no key.
 *
 * Any failed source, or a table under its floor, fails the build, so the host keeps serving
 * the previous deployment rather than a partial one.
 */
import { spawnSync } from 'node:child_process';
import { cpSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { formatIngestScope } from '@civic-ledger/core';
import { createDb } from '@civic-ledger/db';
import {
  buildDir,
  clearBundle,
  nextBuild,
  refuseDatabaseUrls,
  root,
  writeBundle,
} from '../site/bundle';
import { checkSnapshot, countTables, floorsFor, type LatestRun } from './floors';
import { billsPublished, type SnapshotStep, snapshotPlan, votesPublished } from './scope';

refuseDatabaseUrls('snapshot');
clearBundle();

// scope.ts picks both by the date. The host can pin either value.
function pin(name: string): number | undefined {
  const value = process.env[name]?.trim();
  if (!value) return undefined;
  if (!/^\d+$/.test(value)) {
    console.error(`Refusing the snapshot build: ${name} must be a whole number, got "${value}".`);
    process.exit(1);
  }
  return Number(value);
}
const pinned = { congress: pin('SNAPSHOT_CONGRESS'), cycle: pin('SNAPSHOT_CYCLE') };

// Fixed at the start, though the load can run past midnight.
const plan = await snapshotPlan(
  new Date().toISOString().slice(0, 10),
  { votes: votesPublished, bills: billsPublished },
  pinned,
);
const floors = floorsFor(plan);

const stepName = (step: SnapshotStep) => `${step.source} ${formatIngestScope(step.scope)}`;

/** One source and scope, in its own process; false when it failed (and was rolled back). */
function runStep({ source, scope }: SnapshotStep, first: boolean): boolean {
  const tsx = createRequire(join(root, 'package.json')).resolve('tsx/cli');
  const args = [source, '--db', buildDir];
  if (first) args.push('--migrate');
  if (scope.kind === 'congress') args.push('--congress', String(scope.congress));
  if (scope.kind === 'cycle') args.push('--cycle', String(scope.cycle));
  const run = spawnSync(process.execPath, [tsx, 'packages/ingest/src/cli.ts', ...args], {
    cwd: root,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  return run.status === 0;
}

// `--from-db <dir>` packs a copy of a database an operator already loaded with
// `pnpm ingest` (for a local check) instead of running the ingest; the same checks apply, so it
// needs both Congresses and their cycles.
const fromAt = process.argv.indexOf('--from-db');
const fromDb = fromAt === -1 ? undefined : process.argv[fromAt + 1];
if (fromAt !== -1 && !fromDb) {
  console.error('Refusing the snapshot build: --from-db needs a directory.');
  process.exit(2);
}
if (fromDb) {
  cpSync(resolve(fromDb), buildDir, { recursive: true });
  console.log(`Packing a copy of ${fromDb}; no ingest runs.`);
} else {
  console.log(`Loading ${plan.steps.map(stepName).join(', ')}.`);
  for (const [i, step] of plan.steps.entries()) {
    if (runStep(step, i === 0)) continue;
    if (step.required) {
      console.error(`Refusing the snapshot build: ${stepName(step)} did not load.`);
      process.exit(1);
    }
    console.warn(`Building without ${stepName(step)}: it did not load, and it has only begun.`);
  }
}

// The banner's "last loaded" date: when the newest ingest finished, which with `--from-db` is
// earlier than this build.
let loadedAt = new Date().toISOString();
const handle = createDb({ kind: 'pglite', dataDir: buildDir });
if (handle.kind !== 'pglite') throw new Error('The snapshot bundle is a PGlite database.');
try {
  const counts = await countTables(
    (sql) => handle.client.query<Record<string, unknown>>(sql).then((r) => r.rows),
    plan,
  );
  const runs = await handle.client.query<LatestRun>(
    'select distinct on (source_id, scope) source_id as source, scope, status from ingest_run order by source_id, scope, id desc',
  );
  console.table(counts);
  const [latest] = (
    await handle.client.query<{ at: Date | null }>('select max(finished_at) as at from ingest_run')
  ).rows;
  if (latest?.at) loadedAt = new Date(latest.at).toISOString();
  const problems = checkSnapshot(counts, floors, { steps: plan.steps, runs: runs.rows });
  if (problems.length > 0) {
    console.error(`Refusing the snapshot build:\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  // The archive is loaded into memory on every cold start. The 450x550 portraits are about
  // 80 MiB of the 106 MiB of portraits; pages fall back to the 225x275 file without them.
  await handle.client.exec(`delete from person_portrait where variant = '450x550'`);
  await handle.client.exec('VACUUM FULL');
  // PGlite has no autovacuum, so without this the planner has no statistics and a member
  // profile takes tens of seconds instead of about one.
  await handle.client.exec('ANALYZE');
  await handle.client.exec('CHECKPOINT');
} finally {
  await handle.close();
}

// `--static`: pages built to be saved as files by scripts/static/build.ts.
if (process.argv.includes('--static')) process.env.NEXT_PUBLIC_CIVIC_LEDGER_STATIC = '1';
await writeBundle('snapshot', async (query) => {
  const problems = checkSnapshot(await countTables(query, plan), floors);
  if (problems.length > 0) throw new Error(`The packed snapshot lost rows: ${problems.join('; ')}`);
});
nextBuild({
  NEXT_PUBLIC_CIVIC_LEDGER_SNAPSHOT: '1',
  NEXT_PUBLIC_CIVIC_LEDGER_SNAPSHOT_AT: loadedAt,
  NEXT_PUBLIC_CIVIC_LEDGER_DEMO: '',
});
