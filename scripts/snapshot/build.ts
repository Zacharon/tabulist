/**
 * Public snapshot build (docs/DEPLOY_VERCEL.md "Snapshot build"). Runs the full ingest
 * (`pnpm ingest all`: Congress legislators, Voteview, FEC bulk, GovInfo BILLSTATUS, curated
 * YAML, Census boundaries, member portraits) from the official public sources into a fresh
 * PGlite database, checks that every source loaded and that the core tables are not
 * implausibly small, keeps the standard 225x275 portraits only, compacts and packs the database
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
import { createDb } from '@civic-ledger/db';
import {
  buildDir,
  clearBundle,
  nextBuild,
  refuseDatabaseUrls,
  root,
  writeBundle,
} from '../site/bundle';
import { checkSnapshot, SNAPSHOT_FLOORS } from './floors';
import { hasVotesInBothChambers, snapshotScope, voteScopeProblem } from './scope';

refuseDatabaseUrls('snapshot');
clearBundle();

// Without a pin, scope.ts builds nothing until a new Congress has votes. The host can pin either
// value.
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

// `--from-db <dir>` packs a copy of a database an operator already loaded with
// `pnpm ingest all` (for a local check) instead of running the ingest; the same checks apply.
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
  const byDate = await snapshotScope(
    new Date().toISOString().slice(0, 10),
    async (congress) => pinned.congress !== undefined || hasVotesInBothChambers(congress),
  );
  if (!byDate) {
    console.error(
      'Refusing the snapshot build: the new Congress has no votes in both chambers yet. The copy online keeps showing the last Congress. Set SNAPSHOT_CONGRESS to build anyway.',
    );
    process.exit(1);
  }
  const congress = pinned.congress ?? byDate.congress;
  const cycle = pinned.cycle ?? byDate.cycle;
  console.log(`Loading Congress ${congress} and election cycle ${cycle}.`);
  const scope = ['--congress', String(congress), '--cycle', String(cycle)];
  const tsx = createRequire(join(root, 'package.json')).resolve('tsx/cli');
  const ingest = spawnSync(
    process.execPath,
    [tsx, 'packages/ingest/src/cli.ts', 'all', '--db', buildDir, '--migrate', ...scope],
    { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] },
  );
  if (ingest.status !== 0) {
    console.error(`Refusing the snapshot build: the ingest exited with ${String(ingest.status)}.`);
    process.exit(1);
  }
}

const handle = createDb({ kind: 'pglite', dataDir: buildDir });
if (handle.kind !== 'pglite') throw new Error('The snapshot bundle is a PGlite database.');
try {
  const counts = await countTables((sql) => handle.client.query(sql).then((r) => r.rows));
  const runs = await handle.client.query<{ source: string; status: string }>(
    'select distinct on (source_id) source_id as source, status from ingest_run order by source_id, id desc',
  );
  console.table(counts);
  const problems = checkSnapshot(counts, runs.rows);
  // Asked again after the load, which can run past midnight, and for `--from-db`.
  const votes = await handle.client.query<{ latest: number | null }>(
    'select max(congress) as latest from rollcall',
  );
  const mismatch = voteScopeProblem(
    votes.rows[0]?.latest ?? null,
    new Date().toISOString().slice(0, 10),
  );
  if (mismatch && pinned.congress === undefined) problems.push(mismatch);
  if (problems.length > 0) {
    console.error(`Refusing the snapshot build:\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  // The archive is loaded into memory on every cold start. The 450x550 portraits are about
  // 80 MiB of the 106 MiB of portraits; pages fall back to the 225x275 file without them.
  await handle.client.exec(`delete from person_portrait where variant = '450x550'`);
  await handle.client.exec('VACUUM FULL');
  await handle.client.exec('CHECKPOINT');
} finally {
  await handle.close();
}

await writeBundle('snapshot', async (query) => {
  const problems = checkSnapshot(await countTables(query), [], SNAPSHOT_FLOORS, false);
  if (problems.length > 0) throw new Error(`The packed snapshot lost rows: ${problems.join('; ')}`);
});
nextBuild({
  NEXT_PUBLIC_CIVIC_LEDGER_SNAPSHOT: '1',
  NEXT_PUBLIC_CIVIC_LEDGER_SNAPSHOT_AT: new Date().toISOString(),
  NEXT_PUBLIC_CIVIC_LEDGER_DEMO: '',
});

async function countTables(
  query: (sql: string) => Promise<Record<string, unknown>[]>,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of Object.keys(SNAPSHOT_FLOORS)) {
    const rows =
      table === 'current_member'
        ? 'person_card where term_start <= current_date and (term_end is null or term_end > current_date)'
        : table;
    const [row] = await query(`select count(*)::int as n from ${rows}`);
    counts[table] = Number(row?.n ?? 0);
  }
  return counts;
}
