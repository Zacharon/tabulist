/** Decides what `pnpm check:changed` runs. Pure, so a test can hold the rules. */

import { posix } from 'node:path';

const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
/** What biome finds faults in. It also accepts Markdown, but has no rules for it. */
const LINTED = /\.(?:[cm]?[jt]s|[jt]sx|jsonc?|css|html|svg|ya?ml)$/;
/** Imported by path, so vitest's import graph follows them like code. */
const IMPORTED = /^(?:packages|apps)\/[^/]+\/src\/.*\.json$/;
/** Everything here has its own suite: `python3 -m unittest discover -s scripts/finance`. */
const PYTHON = /^scripts\/finance\//;
/**
 * Files that reach a unit test only when the test names them: documents, styles, pictures,
 * workflows, public files, saved contract answers and the settings of tools no unit test runs.
 */
const NAMED_ONLY =
  /\.(?:md|css|png|jpe?g|svg|webp|woff2?)$|^\.github\/|\/(?:public|golden)\/|(?:^|\/)(?:\.\w+ignore|biome\.json|vercel\.json|wrangler\.jsonc|render[.\w]*\.yaml)$/;
/** Records that test helpers load by folder, so no test names the file. */
const FIXTURE = /\/fixtures\//;
/** What a test calls to read a file itself. */
const READS = /node:fs|toMatchFileSnapshot/;
/** What follows a folder in a test when the file's name is not written out. */
const STRING_ENDS = ["'", '"', '`', '$', "/'", '/"', '/`', '/$'];

export interface CheckPlan {
  /** Files for biome, or `.` for the whole repo. */
  lint: string[];
  /** Workspace folders whose types the changes can break; `.` is the root project. */
  typecheck: string[];
  /** Paths for `vitest related` (changed code, and tests it reaches unseen), or every test. */
  tests: string[] | 'all';
  python: boolean;
  /** Why everything runs; empty otherwise. */
  why: string;
  /** Changed documents, styles, settings and the like that no test reads. */
  uncovered: string[];
}

export interface Workspace {
  /** Each workspace folder with the folders its package.json names, for example `apps/web`. */
  folders: Record<string, string[]>;
  /** Every code file in the test folders: tests and their helpers. */
  tests: string[];
  /** The Python files under `scripts/finance`. */
  python: string[];
  /** False when the change deleted the file, or it is not a plain file. */
  exists(file: string): boolean;
  /** A test's or Python file's text. */
  read(file: string): string;
}

export function planChecks(changed: string[], workspace: Workspace): CheckPlan {
  const { folders, exists, read } = workspace;
  const why = reasonForAll(changed, exists);
  if (why) {
    const typecheck = ['.', ...Object.keys(folders)];
    return { lint: ['.'], typecheck, tests: 'all', python: true, why, uncovered: [] };
  }
  const modules = changed.filter((file) => CODE.test(file) || IMPORTED.test(file));
  const named = changed.filter((file) => !modules.includes(file) && !PYTHON.test(file));
  const texts = workspace.tests.map((test) => ({ test, text: read(test) }));
  const reaches = (file: string) =>
    texts.filter(({ test, text }) => reachedUnseen(test, text, file)).map(({ test }) => test);
  const pythonText = workspace.python.map(read).join('\n');
  return {
    lint: changed.includes('biome.json')
      ? ['.']
      : changed.filter((file) => LINTED.test(file) && exists(file)),
    typecheck: foldersToCheck(modules, folders),
    tests: [...new Set([...modules, ...changed.flatMap(reaches)])],
    python: changed.some((file) => PYTHON.test(file) || pythonText.includes(posix.basename(file))),
    why,
    uncovered: named.filter((file) => reaches(file).length === 0),
  };
}

/**
 * Whether a change can reach a test (or test helper) without an import, which is all that
 * `vitest related` follows: it starts a program, or reads a file that it names. A helper counts
 * only for the first, since the files helpers read are fixtures, and those run every test.
 */
function reachedUnseen(test: string, text: string, file: string): boolean {
  if (CODE.test(file) && text.includes('node:child_process')) return true;
  if (!test.endsWith('.test.ts') || !READS.test(text)) return false;
  if (text.includes(posix.basename(file))) return true;
  // A test may build the name from the folder: `../src/lib/finder/${name}.ts`.
  const folder = posix.dirname(file.replace(/^(?:packages|apps)\/[^/]+\//, ''));
  return folder !== '.' && STRING_ENDS.some((end) => text.includes(`/${folder}${end}`));
}

function reasonForAll(changed: string[], exists: (file: string) => boolean): string {
  // Dependencies, compiler and test settings, migrations, data, fixtures, and any file that no
  // rule above knows. Whatever still imports a deleted TypeScript module fails the type check;
  // JavaScript may not.
  const other = changed.find(
    (file) =>
      /(?:^|\/)vitest\.[\w.]*config\.ts$/.test(file) ||
      (FIXTURE.test(file) && !CODE.test(file)) ||
      (/\.[cm]?js$/.test(file) && !exists(file)) ||
      ![CODE, IMPORTED, PYTHON, NAMED_ONLY].some((kind) => kind.test(file)),
  );
  return other ? `${other} changed` : '';
}

function foldersToCheck(modules: string[], folders: Record<string, string[]>): string[] {
  const every = ['.', ...Object.keys(folders)];
  const folderOf = (file: string) => every.find((folder) => file.startsWith(`${folder}/`));
  // `scripts/`, which tests in several folders import by path.
  if (modules.some((file) => !folderOf(file))) return every;
  const hit = new Set(modules.map(folderOf));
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
