/** Decides what `pnpm check:changed` runs. Pure, so a test can hold the rules. */

import { posix } from 'node:path';

const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const LINTED = /\.(?:[cm]?[jt]s|[jt]sx|jsonc?|css)$/;
/** Imported by path, so vitest's import graph follows them like code. */
const IMPORTED = /^(?:packages|apps)\/[^/]+\/src\/.*\.json$/;
/**
 * Files that reach a unit test only when the test names them: documents, styles, pictures, Python,
 * workflows, public files, saved contract answers and the settings of tools no unit test runs.
 */
const NAMED_ONLY =
  /\.(?:md|css|py|png|jpe?g|svg|webp|woff2?)$|^\.github\/|\/(?:public|golden)\/|(?:^|\/)(?:\.\w+ignore|biome\.json|vercel\.json|wrangler\.jsonc|render[.\w]*\.yaml)$/;
/** Records that test helpers load by folder, so no test names the file. */
const FIXTURE = /\/fixtures\//;
/** What a test calls to read a file itself. */
const READS = /node:fs|toMatchFileSnapshot/;
/** What follows a folder in a test when the file's name is not written out. */
const STRING_ENDS = ["'", '"', '`', '$', "/'", '/"', '/`', '/$'];
/** More paths than this risk Windows' command-line limit, and reach most tests anyway. */
export const MOST_FILES = 200;

export interface CheckPlan {
  lint: string[];
  /** Workspace folders whose types the changes can break; `.` is the root project. */
  typecheck: string[];
  /** Paths for `vitest related` (changed code, and tests it reaches unseen), or every test. */
  tests: string[] | 'all';
  /** Why every test runs; empty otherwise. */
  why: string;
}

export interface Workspace {
  /** Each workspace folder with the folders its package.json names, for example `apps/web`. */
  folders: Record<string, string[]>;
  /** Every code file in the test folders: tests and their helpers. */
  tests: string[];
  /** A file's text, or null when the change deleted it. */
  read(file: string): string | null;
}

export function planChecks(changed: string[], { folders, tests, read }: Workspace): CheckPlan {
  const present = changed.filter((file) => read(file) !== null);
  const lint = present.filter((file) => LINTED.test(file));
  const modules = changed.filter((file) => CODE.test(file) || IMPORTED.test(file));
  const typecheck = foldersToCheck(changed, folders);
  const why = reasonForAll(changed, present);
  if (why) return { lint, typecheck, tests: 'all', why };
  const unseen = tests.filter((file) => reachedUnseen(file, read(file) ?? '', changed));
  return { lint, typecheck, tests: [...new Set([...modules, ...unseen])], why };
}

/**
 * Whether a change can reach a test (or test helper) without an import, which is all that
 * `vitest related` follows: it starts a program, or reads a file that it names. A helper counts
 * only for the first, since the files helpers read are fixtures, and those run every test.
 */
function reachedUnseen(test: string, text: string, changed: string[]): boolean {
  if (text.includes('node:child_process') && changed.some((file) => CODE.test(file))) return true;
  if (!test.endsWith('.test.ts') || !READS.test(text)) return false;
  return changed.some((file) => {
    if (text.includes(posix.basename(file))) return true;
    // A test may build the name from the folder: `../src/lib/finder/${name}.ts`.
    const folder = posix.dirname(file.replace(/^(?:packages|apps)\/[^/]+\//, ''));
    return folder !== '.' && STRING_ENDS.some((end) => text.includes(`/${folder}${end}`));
  });
}

function reasonForAll(changed: string[], present: string[]): string {
  if (changed.length > MOST_FILES) return `${changed.length} files changed`;
  // Dependencies, test settings, migrations, data, fixtures and anything not known to be harmless.
  // Whatever still imports a deleted TypeScript module fails the typecheck; JavaScript may not.
  const other = changed.find(
    (file) =>
      /(?:^|\/)vitest\.[\w.]*config\.ts$/.test(file) ||
      (FIXTURE.test(file) && !CODE.test(file)) ||
      (/\.[cm]?js$/.test(file) && !present.includes(file)) ||
      ![CODE, IMPORTED, NAMED_ONLY].some((kind) => kind.test(file)),
  );
  return other ? `${other} changed` : '';
}

function foldersToCheck(changed: string[], folders: Record<string, string[]>): string[] {
  const every = ['.', ...Object.keys(folders)];
  const folderOf = (file: string) => every.find((folder) => file.startsWith(`${folder}/`));
  const touched = changed.filter((file) => CODE.test(file) || /\.json$|^pnpm-/.test(file));
  // Dependencies, shared settings and `scripts/`, which tests in several folders import by path.
  if (touched.some((file) => !folderOf(file))) return every;
  const hit = new Set(touched.map(folderOf));
  for (let size = 0; size !== hit.size; ) {
    size = hit.size;
    for (const [folder, uses] of Object.entries(folders))
      if (uses.some((used) => hit.has(used))) hit.add(folder);
  }
  // Two sets of tests import other packages' files by path, which package.json does not show:
  // the web app's and the root project's Postgres suite.
  const byPath = (folder: string) => folder === '.' || folder === 'apps/web';
  return every.filter((folder) => hit.has(folder) || (hit.size > 0 && byPath(folder)));
}
