import { afterAll, vi } from 'vitest';

const cwd = process.cwd();

/**
 * Test files share their worker (`isolate: false` in vitest.config.ts), so nothing may carry over
 * to the next file. After each file Vitest undoes spies and module mocks; this undoes the rest,
 * even when a hook or test in the file threw. Between the tests of one file, clean up yourself.
 */
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  process.chdir(cwd);
});
