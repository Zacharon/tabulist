/**
 * `pnpm check:changed`: lint, types and unit tests for this branch's changes only. It is for use
 * while working; `pnpm check` and CI still run everything. It looks at the files in the folder,
 * saved or not committed, so it proves nothing about a commit.
 *
 *   pnpm check:changed                 compare with origin/main
 *   pnpm check:changed --base HEAD     only what is not committed yet
 *   pnpm check:changed --list          print the plan and run nothing
 */
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { type CheckPlan, planChecks } from './plan';

/** Never run here, whatever changed. */
const ELSEWHERE = [
  'build',
  'Postgres tests (pnpm test:pg)',
  'browser tests',
  'dependency audit',
  'curated data (pnpm curate:validate)',
  'workflow lint',
  'secret scan',
];
/** Windows allows 32,767 characters in a command line. */
const LONGEST_COMMAND = 30_000;

function git(root: string, ...args: string[]): string[] | null {
  const { status, stdout } = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 2 ** 28,
  });
  return status === 0 ? stdout.split('\0').filter(Boolean) : null;
}

/** Changed and new files since the point where this branch left `base`; null without one. */
function changedFiles(root: string, base: string) {
  const since = git(root, 'merge-base', base, 'HEAD')?.[0]?.trim();
  if (!since) return null;
  const changed = git(root, 'diff', '--name-only', '--no-renames', '-z', since);
  const added = git(root, 'ls-files', '--others', '--exclude-standard', '-z');
  return changed && added && { since, files: [...new Set([...changed, ...added])] };
}

function planFor(root: string, files: string[]): CheckPlan {
  const glob = (pattern: string | string[]) =>
    globSync(pattern, { cwd: root }).map((file) => file.replaceAll('\\', '/'));
  const read = (file: string) => readFileSync(join(root, file), 'utf8');
  const packages = glob(['packages/*/package.json', 'apps/*/package.json']).map((file) => ({
    folder: dirname(file),
    manifest: JSON.parse(read(file)),
  }));
  const uses = ({ manifest }: (typeof packages)[number]) => {
    const names = { ...manifest.dependencies, ...manifest.devDependencies };
    return packages.filter((p) => p.manifest.name in names).map((p) => p.folder);
  };
  return planChecks(files, {
    folders: Object.fromEntries(packages.map((p) => [p.folder, uses(p)])),
    tests: glob(['packages/*/test/**/*.ts', 'apps/*/test/**/*.ts']),
    python: glob('scripts/finance/*.py'),
    exists: (file) => statSync(join(root, file), { throwIfNoEntry: false })?.isFile() ?? false,
    read,
  });
}

interface Step {
  label: string;
  dir: string;
  command: string;
  args: string[];
}

/** A tool from `dir`'s packages, run with this Node: no package manager start-up. */
function tool(root: string, dir: string, label: string, bin: string, args: string[]): Step {
  const file = join(root, dir, 'node_modules', bin);
  return { label, dir, command: process.execPath, args: [file, ...args] };
}

/** Where a folder's type check keeps its result; the next one is then about three times cheaper. */
const stateOf = (dir: string) =>
  `node_modules/.cache/check/${dir === '.' ? 'root' : dir.replaceAll('/', '-')}.tsbuildinfo`;

function typeSteps(root: string, dir: string): Step[] {
  const project = ['--project', dir, '--incremental', '--tsBuildInfoFile', stateOf(dir)];
  const label = `types in ${dir === '.' ? 'the root' : dir}`;
  const types = tool(root, '.', label, 'typescript/bin/tsc', ['--noEmit', ...project]);
  if (dir !== 'apps/web') return [types];
  return [tool(root, dir, 'route types', 'next/dist/bin/next', ['typegen']), types];
}

/** The name differs by system, and on Windows a name can be a stub that only opens the Store. */
function findPython(): string {
  const isPython3 = ['-c', 'import sys; sys.exit(sys.version_info[0] != 3)'];
  const works = (name: string) => spawnSync(name, isPython3).status === 0;
  // Without one, the step for `python3` fails and says so.
  return ['python3', 'python', 'py'].find(works) ?? 'python3';
}

function stepsFor(root: string, plan: CheckPlan): Step[] {
  const fits = (files: string[]) => files.join('   ').length < LONGEST_COMMAND;
  const steps: Step[] = [];
  if (plan.lint.length > 0) {
    const files = fits(plan.lint) ? plan.lint : ['.'];
    const label = files[0] === '.' ? 'lint of the whole repo' : 'lint';
    const args = ['check', '--no-errors-on-unmatched', ...files];
    steps.push(tool(root, '.', label, '@biomejs/biome/bin/biome', args));
  }
  steps.push(...plan.typecheck.flatMap((dir) => typeSteps(root, dir)));
  if (plan.tests === 'all' || !fits(plan.tests))
    steps.push(tool(root, '.', 'every unit test', 'vitest/vitest.mjs', ['run']));
  else if (plan.tests.length > 0) {
    // A changed file that no test imports is not a failure.
    const args = ['related', '--run', '--passWithNoTests', ...plan.tests];
    steps.push(tool(root, '.', 'unit tests the changes reach', 'vitest/vitest.mjs', args));
  }
  if (plan.python) {
    const args = ['-B', '-m', 'unittest', 'discover', '-s', 'scripts/finance'];
    steps.push({ label: 'Python tests', dir: '.', command: findPython(), args });
  }
  return steps;
}

function passes(root: string, { label, dir, command, args }: Step): boolean {
  const started = performance.now();
  const { status, error } = spawnSync(command, args, { cwd: join(root, dir), stdio: 'inherit' });
  if (error) console.error(error.message);
  const seconds = ((performance.now() - started) / 1000).toFixed(0);
  console.log(`${status === 0 ? 'ok  ' : 'FAIL'} ${label} ${seconds}s`);
  return status === 0;
}

/** Changed code that no type check included: some scripts are in no tsconfig. */
function untyped(root: string, plan: CheckPlan, files: string[]): string[] {
  const states = plan.typecheck
    .map((dir) => join(root, stateOf(dir)))
    .filter((file) => existsSync(file))
    .map((file) => readFileSync(file, 'utf8'));
  // Names in a saved result start from its own folder, three levels down.
  return files.filter(
    (file) =>
      /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) &&
      existsSync(join(root, file)) &&
      !states.some((state) => state.includes(`"../../../${file}"`)),
  );
}

/** Checks the repo at `root` and returns the exit code. */
export function checkChanged(root: string, argv: string[]): number {
  const { values } = parseArgs({
    args: argv,
    options: { base: { type: 'string', default: 'origin/main' }, list: { type: 'boolean' } },
  });
  const change = changedFiles(root, values.base);
  if (!change) {
    console.error(
      `Nothing was checked: git finds no commit that "${values.base}" and this branch share. ` +
        'Run `git fetch origin main`, or name another start with --base.',
    );
    return 2;
  }
  const { files, since } = change;
  if (files.length === 0) {
    console.log(`Nothing was checked: no file changed since ${since.slice(0, 7)}.`);
    return 0;
  }
  const plan = planFor(root, files);
  if (values.list) {
    console.log(JSON.stringify({ since, files, ...plan }, null, 2));
    return 0;
  }
  console.log(
    `Changed files since ${since.slice(0, 7)}, with what is not committed: ${files.length}.${plan.why ? ` Running everything here: ${plan.why}.` : ''}`,
  );
  const steps = stepsFor(root, plan);
  const failed = steps.filter((step) => !passes(root, step)).map(({ label }) => label);

  const skipped = [
    ...(plan.lint.length > 0 ? [] : ['lint']),
    ...(plan.typecheck.length > 0 ? [] : ['types']),
    ...(plan.tests.length > 0 ? [] : ['unit tests']),
    ...(plan.python ? [] : ['Python tests']),
    ...ELSEWHERE,
  ];
  console.log(`\nRan: ${steps.map(({ label }) => label).join(', ') || 'nothing'}.`);
  console.log(`Not run: ${skipped.join(', ')}.`);
  if (plan.uncovered.length > 0)
    console.log(`Read by no test or type check: ${plan.uncovered.join(', ')}.`);
  const outside = untyped(root, plan, files);
  if (outside.length > 0) console.log(`In no type check: ${outside.join(', ')}.`);
  if (failed.length > 0) console.error(`Failed: ${failed.join(', ')}.`);
  else if (steps.length > 0) console.log('What ran found no problem.');
  return failed.length > 0 ? 1 : 0;
}
