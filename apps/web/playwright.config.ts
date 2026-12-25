import { defineConfig, devices } from '@playwright/test';

/**
 * E2E against a production build (`next build` runs first via `pnpm test:e2e`).
 * Port 3300 serves the fictional seed; 3301 the seed plus 560 fictional members (600 rows)
 * for the performance budget. Each server gets its own throwaway PGlite.
 */
// E2E_PORT / E2E_SCALE_PORT let two worktrees run the suite on one machine at once.
const PORT = Number(process.env.E2E_PORT ?? 3300);
const SCALE_PORT = Number(process.env.E2E_SCALE_PORT ?? 3301);

// Only `performance` reads the 600-row server, and servers start one after the other, so a run
// limited to other projects (the desktop shards in CI) skips it. No `--project` runs them all.
const projects = process.argv.flatMap((arg, i, args) => {
  if (arg.startsWith('--project=')) return [arg.slice('--project='.length)];
  return arg === '--project' ? [args[i + 1] ?? ''] : [];
});
const needsScale =
  projects.length === 0 || projects.some((name) => !['desktop', 'screenshots'].includes(name));

const server = (port: number, extraPeople = '') => ({
  command: `node e2e/support/start-server.mjs ${port}${extraPeople}`,
  url: `http://localhost:${port}/sources`,
  timeout: 180_000,
  reuseExistingServer: false,
  stdout: 'ignore' as const,
});

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  timeout: 60_000,
  // Four workers share one machine with two Next servers; allow for slow navigations.
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      testIgnore: /(screenshots|performance)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // Runs after the functional suite so timing is not skewed by parallel tests.
      name: 'performance',
      testMatch: /performance\.spec\.ts/,
      dependencies: ['desktop'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'screenshots',
      testMatch: /screenshots\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [server(PORT), ...(needsScale ? [server(SCALE_PORT, ' 560')] : [])],
});
