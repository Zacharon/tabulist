import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkChanged } from '../../../scripts/check/changed';

const PAGE = 'apps/web/app/page.tsx';
const TOOLS = {
  biome: 'node_modules/@biomejs/biome/bin/biome',
  tsc: 'node_modules/typescript/bin/tsc',
  vitest: 'node_modules/vitest/vitest.mjs',
  next: 'apps/web/node_modules/next/dist/bin/next',
};
let root: string;
let output: string;

const write = (file: string, text: string) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
function git(...args: string[]) {
  const { status, stderr } = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (status !== 0) throw new Error(stderr);
}
const commit = (message: string) => {
  git('add', '-A');
  git('commit', '-qm', message);
};
/** Runs the command and returns its exit code; `output` holds what it printed. */
const check = (...args: string[]) => {
  output = '';
  return checkChanged(root, args);
};
/** What the stand-in tools were called with. */
const calls = () => readFileSync(join(root, 'node_modules/calls'), 'utf8').trim().split('\n');

beforeEach(() => {
  // A git hook that runs these tests names its own repo in GIT_DIR and the like.
  for (const name of Object.keys(process.env))
    if (name.startsWith('GIT_')) vi.stubEnv(name, undefined);
  for (const method of ['log', 'error'] as const)
    vi.spyOn(console, method).mockImplementation((text) => {
      output += `${text}\n`;
    });
  root = mkdtempSync(join(tmpdir(), 'check-changed-'));
  write('.gitignore', 'node_modules\n');
  write('node_modules/calls', '');
  for (const [name, file] of Object.entries(TOOLS)) {
    const log = JSON.stringify(join(root, 'node_modules/calls'));
    const line = `['${name}', ...process.argv.slice(2)].join(' ') + '\\n'`;
    write(file, `import('node:fs').then((fs) => fs.appendFileSync(${log}, ${line}));`);
  }
  write('apps/web/package.json', '{"name":"web"}');
  write(PAGE, 'export {};\n');
  write('docs/API.md', 'Text\n');
  git('init', '-qb', 'main');
  // This scratch repo only: no name, signing key or hooks from the computer.
  appendFileSync(
    join(root, '.git/config'),
    '[user]\nname = Test\nemail = test@example.invalid\n[commit]\ngpgsign = false\n[core]\nhooksPath = node_modules/none\n',
  );
  commit('First');
  git('switch', '-qc', 'work');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

it('says that nothing was checked when no file changed', () => {
  expect(check('--base', 'main')).toBe(0);
  expect(output).toMatch(/^Nothing was checked: no file changed/);
  expect(calls()).toEqual(['']);
});

it('explains a start that git cannot find, and fails', () => {
  expect(check()).toBe(2);
  expect(output).toContain('Nothing was checked: git finds no commit that "origin/main"');
  expect(output).toContain('git fetch origin main');
});

it('checks committed, uncommitted and new files since the base', () => {
  appendFileSync(join(root, PAGE), '// one\n');
  commit('Second');
  write('apps/web/app/new.ts', 'export {};\n');
  expect(check('--base', 'main')).toBe(0);
  const files = `${PAGE} apps/web/app/new.ts`;
  expect(calls()).toEqual([
    `biome check --no-errors-on-unmatched ${files}`,
    expect.stringMatching(/^tsc --noEmit --project \. .*root\.tsbuildinfo$/),
    'next typegen',
    expect.stringMatching(/^tsc --noEmit --project apps\/web .*apps-web\.tsbuildinfo$/),
    `vitest related --run --passWithNoTests ${files}`,
  ]);
  expect(output).toMatch(
    /Not run: Python tests, build, Postgres tests .*browser tests.*secret scan/,
  );

  expect(check('--base', 'HEAD', '--list')).toBe(0);
  expect(JSON.parse(output)).toMatchObject({ files: ['apps/web/app/new.ts'], why: '' });
  expect(calls()).toHaveLength(5);
});

it.each(Object.entries(TOOLS))('fails when %s fails', (_name, file) => {
  write(file, 'process.exit(3);');
  appendFileSync(join(root, PAGE), '// one\n');
  expect(check('--base', 'main')).toBe(1);
  expect(output).toContain('\nFailed: ');
  expect(output).not.toContain('no problem');
});

it('names the files that no check reads', () => {
  appendFileSync(join(root, 'docs/API.md'), 'More\n');
  expect(check('--base', 'main')).toBe(0);
  expect(output).toContain('Ran: nothing.\nNot run: lint, types, unit tests, Python tests, build');
  expect(output).toContain('Read by no test or type check: docs/API.md.');
  expect(output).not.toContain('no problem');
});

it('names code that is in no type check', () => {
  appendFileSync(join(root, PAGE), '// one\n');
  write('scripts/tool.ts', 'export {};\n');
  write('node_modules/.cache/check/apps-web.tsbuildinfo', `{"fileNames":["../../../${PAGE}"]}`);
  check('--base', 'main');
  expect(output).toContain('In no type check: scripts/tool.ts.');
});

it('gives lint and tests the whole repo when the names do not fit in a command', () => {
  for (let i = 0; i < 300; i += 1) write(`apps/web/app/${'long'.repeat(25)}${i}.ts`, '');
  expect(check('--base', 'main')).toBe(0);
  expect(calls()).toContain('biome check --no-errors-on-unmatched .');
  expect(calls()).toContain('vitest run');
});
