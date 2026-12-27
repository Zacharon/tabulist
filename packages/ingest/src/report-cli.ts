import { resolve } from 'node:path';
import { attestReadOnlyCredentials, createDb, dbConfigFromEnv } from '@civic-ledger/db';
import { Command, InvalidArgumentError } from 'commander';
import { defaultScope } from './default-scope';
import { qualityReport } from './report';

/** `pnpm ingest:report`: join coverage and industry-coding gaps after a load (read-only). */
const positiveInt = (value: string) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0)
    throw new InvalidArgumentError('must be a positive integer');
  return parsed;
};
const defaults = defaultScope();

const program = new Command('ingest:report')
  .description('Print data-quality metrics (JSON) for a loaded database.')
  .option('--congress <n>', 'congress', positiveInt, defaults.congress)
  .option('--cycle <yyyy>', 'FEC cycle', positiveInt, defaults.cycle)
  .option('--db <dir>', 'PGlite data directory (default: $DATABASE_URL, else .pglite/dev)')
  .action(async (opts: { congress: number; cycle: number; db?: string }) => {
    const config = opts.db
      ? ({ kind: 'pglite', dataDir: resolve(opts.db) } as const)
      : dbConfigFromEnv(process.env, { readOnly: true });
    // Same read-only attestation as web and MCP (DECISIONS A61): a writable login is refused
    // in production unless DB_ALLOW_OWNER_CREDENTIALS=1; PGlite is skipped. Production also
    // stops when the check could not run.
    const attestation = await attestReadOnlyCredentials(config, process.env);
    if (attestation.action === 'refuse') throw new Error(attestation.message);
    if (attestation.action === 'unverified' && process.env.NODE_ENV === 'production') {
      throw new Error(
        'database is not ready: the read-only credentials could not be verified' +
          (attestation.code ? ` (${attestation.code})` : ''),
      );
    }
    if (attestation.action === 'warn') {
      console.error(
        JSON.stringify({
          level: 'warn',
          event: 'db.readonly_attestation',
          problems: attestation.problems,
          warnings: attestation.warnings,
        }),
      );
    }
    const handle = createDb(config);
    try {
      console.log(
        JSON.stringify(await qualityReport(handle.db, opts.congress, opts.cycle), null, 2),
      );
    } finally {
      await handle.close();
    }
  });

await program.parseAsync();
