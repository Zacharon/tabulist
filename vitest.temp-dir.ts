import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TEMPLATE_DIR_ENV, templateDir } from './packages/db/src/testing';

const PREFIX = 'tabulist-test-run-';
const WEEK_MS = 7 * 86_400_000;
/** Node reads TMPDIR on Linux and macOS, TEMP or TMP on Windows. */
const VARIABLES = ['TMPDIR', 'TEMP', 'TMP'] as const;

const remove = (path: string) => {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  } catch (error) {
    // A leftover folder must not fail a passing run; a run a week later removes it.
    console.warn(`Could not delete ${path}: ${(error as NodeJS.ErrnoException).code}`);
  }
};

/**
 * Gives each test run its own temporary folder and deletes it afterwards. Tests make hundreds of
 * temporary folders (about 180 MB in a full run) and few of them clean up. Runs that were killed
 * leave their folder behind, so a run also deletes any that are over a week old.
 */
export default function setup(): () => void {
  const shared = tmpdir();
  for (const name of readdirSync(shared)) {
    if (!name.startsWith(PREFIX)) continue;
    const path = join(shared, name);
    const modified = statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? Date.now();
    if (Date.now() - modified > WEEK_MS) remove(path);
  }

  // The migrated database template is meant to outlive the run.
  process.env[TEMPLATE_DIR_ENV] ??= templateDir();
  const own = mkdtempSync(join(shared, PREFIX));
  const before = VARIABLES.map((name) => [name, process.env[name]] as const);
  for (const name of VARIABLES) process.env[name] = own;
  return () => {
    // Watch mode runs setup again after a config change, and must not start from a deleted folder.
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    remove(own);
  };
}
