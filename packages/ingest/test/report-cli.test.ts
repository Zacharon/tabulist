import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const CLI = fileURLToPath(new URL('../src/report-cli.ts', import.meta.url));
const TSX = fileURLToPath(new URL('../../../node_modules/tsx/dist/cli.mjs', import.meta.url));
// A cold start takes far longer while the full suite runs; see packages/mcp/test/cli-credentials.
const CLI_BUDGET_MS = 120_000;

function report(NODE_ENV: string) {
  const { DATABASE_URL, DB_ALLOW_OWNER_CREDENTIALS, ...rest } = process.env;
  return spawnSync(process.execPath, [TSX, CLI], {
    // Nothing listens on port 1, so the login check cannot run.
    env: {
      ...rest,
      NODE_ENV,
      DATABASE_URL_READONLY: 'postgres://reader:reader-secret@127.0.0.1:1/civic',
    },
    encoding: 'utf8',
    timeout: CLI_BUDGET_MS,
  });
}

it('ingest:report stops in production when the login check could not run', {
  timeout: 2 * CLI_BUDGET_MS + 10_000,
}, () => {
  const unverified = /read-only credentials could not be verified \(ECONNREFUSED\)/;
  const production = report('production');
  expect(production.status).toBe(1);
  expect(production.stdout).toBe('');
  expect(production.stderr).toMatch(unverified);
  expect(production.stderr).not.toContain('reader-secret');
  // Development goes on to the report, which then fails on the connection itself.
  expect(report('development').stderr).not.toMatch(unverified);
});
