import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { TEMPLATE_DIR_ENV, templateDir } from './packages/db/src/testing';

/**
 * Gives each test run its own temporary folder and deletes it afterwards. Tests make hundreds of
 * temporary folders (about 180 MB in a full run) and few of them clean up. It deletes nothing
 * else: a run that is killed leaves its one `tabulist-test-run-` folder behind.
 */
export default function setup(): () => void {
  const own = mkdtempSync(join(resolve(tmpdir()), 'tabulist-test-run-'));
  const changes = {
    // The migrated database template is meant to outlive the run.
    [TEMPLATE_DIR_ENV]: templateDir(),
    // Node reads TMPDIR on Linux and macOS, TEMP or TMP on Windows.
    TMPDIR: own,
    TEMP: own,
    TMP: own,
  };
  const before = Object.keys(changes).map((name) => [name, process.env[name]] as const);
  Object.assign(process.env, changes);
  return () => {
    // Watch mode runs setup again after a config change, and must not start from a deleted folder.
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    try {
      // Links inside are removed, not followed.
      rmSync(own, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch (error) {
      // A leftover folder must not fail a passing run.
      console.warn(`Could not delete ${own}: ${(error as NodeJS.ErrnoException).code}`);
    }
  };
}
