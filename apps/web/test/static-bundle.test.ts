import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, type Plugin } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { bundleClient, bundleWorker, englishOnlyZod } from '../../../scripts/static/client-bundle';

const root = join(import.meta.dirname, '..', '..', '..');
/** Phrases from zod's Indonesian, Dutch and Italian messages, in letters no bundler escapes. */
const TRANSLATED = ['Input tidak valid', 'Ongeldige invoer', 'Input non valido'];

describe('static copy: zod carries only its English messages', () => {
  const dir = mkdtempSync(join(tmpdir(), 'static-bundle-'));
  const code: Record<string, string> = {};

  beforeAll(async () => {
    await Promise.all([
      bundleClient(join(dir, 'browser')),
      bundleWorker(join(dir, 'closed.js'), {}, false),
      bundleWorker(join(dir, 'open.js'), {}, true),
    ]);
    code.browser = readdirSync(join(dir, 'browser'), { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.js'))
      .map((name) => readFileSync(join(dir, 'browser', name), 'utf8'))
      .join('\n');
    for (const name of ['closed', 'open'])
      code[name] = readFileSync(join(dir, `${name}.js`), 'utf8');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it.each(['browser', 'open', 'closed'])('%s bundle', (name) => {
    expect(TRANSLATED.filter((phrase) => code[name]?.includes(phrase))).toEqual([]);
  });

  it.each(['browser', 'open'])('%s bundle still has the English ones', (name) => {
    expect(code[name]).toContain('Invalid input: expected');
  });
});

describe('englishOnlyZod', () => {
  const bundle = async (contents: string, plugin: Plugin) => {
    const { outputFiles } = await build({
      stdin: { contents, resolveDir: root },
      bundle: true,
      format: 'esm',
      write: false,
      logLevel: 'silent',
      plugins: [plugin],
    });
    return outputFiles[0]?.text ?? '';
  };
  const usesZod = "import { z } from 'zod'; export { z };";

  it('leaves the error messages as they were', async () => {
    const text = await bundle(usesZod, englishOnlyZod());
    const bundled: { z: typeof z } = await import(
      `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`
    );
    const issues = (lib: typeof z) =>
      lib
        .object({
          chamber: lib.enum(['house', 'senate']),
          limit: lib.number().int().max(5),
          state: lib.string().length(2),
          email: lib.email(),
          absent: lib.string(),
        })
        .strict()
        .safeParse({ chamber: 'x', limit: 9, state: 'WAA', email: 'no', extra: 1 }).error?.issues;
    expect(issues(bundled.z)).toHaveLength(6);
    expect(issues(bundled.z)).toEqual(issues(z));
  });

  it('fails the build when zod is bundled and its list of locales was not found', async () => {
    await expect(bundle(usesZod, englishOnlyZod(/no-such-file/))).rejects.toThrow(
      "zod's translations are not left out",
    );
  });

  it('has nothing to say about a bundle without zod', async () => {
    await expect(bundle('export const a = 1;', englishOnlyZod())).resolves.toContain('a = 1');
  });
});
