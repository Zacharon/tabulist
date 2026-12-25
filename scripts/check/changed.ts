/**
 * `pnpm check:changed`: lint, typecheck and unit tests for this branch's changes only. It is for
 * use while working; `pnpm check` and CI still run everything.
 *
 *   pnpm check:changed                 compare with origin/main
 *   pnpm check:changed --base HEAD     only what is not committed yet
 *   pnpm check:changed --list          print the plan and run nothing
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { MOST_FILES, planChecks } from './plan';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { values } = parseArgs({
  options: { base: { type: 'string', default: 'origin/main' }, list: { type: 'boolean' } },
});

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const [mergeBase = ''] = git('merge-base', values.base, 'HEAD').map((s) => s.trim());
const changed = [
  ...git('diff', '--name-only', '--no-renames', '-z', mergeBase),
  ...git('ls-files', '--others', '--exclude-standard', '-z'),
];
const read = (file: string) =>
  existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : null;
const glob = (pattern: string | string[]) =>
  globSync(pattern, { cwd: root }).map((file) => file.replaceAll('\\', '/'));
const packages = glob(['packages/*/package.json', 'apps/*/package.json']).map((file) => ({
  folder: dirname(file),
  manifest: JSON.parse(read(file) ?? '{}'),
}));
const folders = Object.fromEntries(
  packages.map(({ folder, manifest }) => {
    const uses = { ...manifest.dependencies, ...manifest.devDependencies };
    return [folder, packages.filter((p) => p.manifest.name in uses).map((p) => p.folder)];
  }),
);
const plan = planChecks([...new Set(changed)], {
  folders,
  tests: glob(['packages/*/test/**/*.ts', 'apps/*/test/**/*.ts']),
  read,
});

console.log(
  `${changed.length} changed files since ${mergeBase.slice(0, 7)}. Typecheck: ${plan.typecheck.join(', ') || 'none'}. ` +
    `Tests: ${plan.tests === 'all' ? `all (${plan.why})` : plan.tests.length === 0 ? 'none' : 'those the changes reach'}.`,
);
if (values.list) {
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}

const failed: string[] = [];
/** Runs a tool with this Node, skipping the package manager's start-up. */
function run(label: string, dir: string, bin: string, args: string[]) {
  const started = performance.now();
  const cwd = join(root, dir);
  const { status, error } = spawnSync(process.execPath, [join(cwd, 'node_modules', bin), ...args], {
    cwd,
    stdio: 'inherit',
  });
  if (error) console.error(error.message);
  if (status !== 0) failed.push(label);
  console.log(
    `${status === 0 ? 'ok  ' : 'FAIL'} ${label} ${((performance.now() - started) / 1000).toFixed(0)}s`,
  );
}

if (plan.lint.length > 0) {
  const files = plan.lint.length > MOST_FILES ? ['.'] : plan.lint;
  run('lint', '.', '@biomejs/biome/bin/biome', ['check', '--no-errors-on-unmatched', ...files]);
}
for (const dir of plan.typecheck) {
  if (dir === 'apps/web') run('next typegen', dir, 'next/dist/bin/next', ['typegen']);
  // The root's compiler, for every folder. The saved state makes the next check of an unchanged
  // folder about three times cheaper.
  const state = `node_modules/.cache/check/${dir.replaceAll('/', '-')}.tsbuildinfo`;
  const project = ['--project', dir, '--incremental', '--tsBuildInfoFile', state];
  run(`typecheck ${dir}`, '.', 'typescript/bin/tsc', ['--noEmit', ...project]);
}
if (plan.tests === 'all') run('tests', '.', 'vitest/vitest.mjs', ['run']);
else if (plan.tests.length > 0)
  run('tests', '.', 'vitest/vitest.mjs', ['related', '--run', ...plan.tests]);

if (failed.length > 0) {
  console.error(`Failed: ${failed.join(', ')}`);
  process.exit(1);
}
console.log('Changed files pass. `pnpm check` and CI still run everything.');
