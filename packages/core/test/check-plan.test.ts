import { describe, expect, it } from 'vitest';
import { planChecks } from '../../../scripts/check/plan';

const answers = 'apps/web/test/openapi.test.ts';
const files: Record<string, string> = {
  'apps/web/src/lib/format.ts': '',
  'apps/web/app/page.tsx': '',
  'apps/web/app/globals.css': '',
  'apps/web/test/format.test.ts': "import { formatDate } from '../src/lib/format';",
  [answers]: "expect(text).toMatchFileSnapshot('./golden/openapi.json');",
  'packages/core/src/dispatch.ts': '',
  'apps/web/src/lib/finder/mount.ts': '',
  'apps/web/test/address.test.ts':
    "import 'node:fs'; for (const name of NAMES) read('../src/lib/finder/' + name);",
  'packages/ingest/src/cli.ts': '',
  'packages/ingest/test/pipeline.test.ts': "import { spawn } from 'node:child_process';",
  'apps/web/test/colors.test.ts': "import 'node:fs'; read('../app/globals.css', 'app');",
  'packages/db/migrations/0001.sql': '',
  'scripts/static/head.ts': '',
  'docs/API.md': '',
  'biome.json': '',
  'scripts/finance/national.py': "open('packages/core/src/capabilities/offices.json')",
  'packages/core/src/capabilities/offices.json': '',
  'vitest.config.ts': '',
};
const workspace = {
  folders: {
    'apps/web': ['packages/core', 'packages/db'],
    'packages/core': ['packages/db'],
    'packages/db': [],
    'packages/ingest': ['packages/core', 'packages/db'],
  },
  tests: Object.keys(files).filter((file) => file.endsWith('.test.ts')),
  python: ['scripts/finance/national.py'],
  exists: (file: string) => file in files,
  read: (file: string) => files[file] ?? '',
};
const plan = (...changed: string[]) => planChecks(changed, workspace);
const startsProgram = 'packages/ingest/test/pipeline.test.ts';
const readsCss = 'apps/web/test/colors.test.ts';

describe('planChecks', () => {
  it('checks the web app, the root project and the tests a web change reaches without an import', () => {
    expect(plan('apps/web/src/lib/format.ts', 'apps/web/app/globals.css')).toEqual({
      lint: ['apps/web/src/lib/format.ts', 'apps/web/app/globals.css'],
      typecheck: ['.', 'apps/web'],
      tests: ['apps/web/src/lib/format.ts', startsProgram, readsCss],
      python: false,
      why: '',
      uncovered: [],
    });
  });

  it('follows records that code imports, and leaves saved answers to the tests that name them', () => {
    expect(plan('packages/core/src/directory.json')).toMatchObject({
      tests: ['packages/core/src/directory.json'],
      why: '',
    });
    expect(plan('apps/web/test/golden/openapi.json')).toMatchObject({ tests: [answers], why: '' });
  });

  it('runs a test that builds the name of a changed file from its folder', () => {
    expect(plan('apps/web/src/lib/finder/mount.ts').tests).toContain(
      'apps/web/test/address.test.ts',
    );
  });

  it('typechecks every folder that uses a changed package', () => {
    expect(plan('packages/core/src/dispatch.ts').typecheck).toEqual([
      '.',
      'apps/web',
      'packages/core',
      'packages/ingest',
    ]);
    expect(plan('scripts/static/head.ts').typecheck).toEqual([
      '.',
      ...Object.keys(workspace.folders),
    ]);
  });

  it('leaves out a test that reads other files', () => {
    expect(plan('apps/web/app/page.tsx').tests).toEqual(['apps/web/app/page.tsx', startsProgram]);
  });

  it('runs nothing for documents no test names', () => {
    expect(plan('docs/API.md')).toEqual({
      lint: [],
      typecheck: [],
      tests: [],
      python: false,
      why: '',
      uncovered: ['docs/API.md'],
    });
  });

  it('lints pages, pictures and workflows too', () => {
    const others = [
      'apps/web/public/lookup.html',
      'apps/web/app/icon.svg',
      '.github/workflows/ci.yml',
    ];
    expect(planChecks(others, { ...workspace, exists: () => true })).toMatchObject({
      lint: others,
      why: '',
    });
  });

  it('lints the whole repo, and nothing more, when the lint rules change', () => {
    expect(plan('biome.json')).toMatchObject({ lint: ['.'], typecheck: [], tests: [] });
  });

  it('runs the Python tests for their own files and for records they read', () => {
    expect(plan('scripts/finance/national.py')).toMatchObject({ python: true, uncovered: [] });
    expect(plan('packages/core/src/capabilities/offices.json').python).toBe(true);
  });

  it.each([
    ['a migration', 'packages/db/migrations/0001.sql'],
    ['the test settings', 'vitest.config.ts'],
    ['a fixture', 'packages/ingest/test/fixtures/photo.jpg'],
    ['a dependency', 'packages/core/package.json'],
    ['the lockfile', 'pnpm-lock.yaml'],
    ['a deleted JavaScript module', 'apps/web/gone.mjs'],
    ['a kind of file it does not know', 'packages/core/src/rules.toml'],
  ])('runs everything for %s', (_what, file) => {
    expect(plan('apps/web/app/page.tsx', file)).toMatchObject({
      lint: ['.'],
      typecheck: ['.', ...Object.keys(workspace.folders)],
      tests: 'all',
      python: true,
    });
    expect(plan('apps/web/app/page.tsx', file).why).toContain(file);
  });
});
