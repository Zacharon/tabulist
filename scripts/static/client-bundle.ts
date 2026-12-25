/**
 * Bundles the browser code of the static copy: the search pages' own components, with their
 * server imports pointed at apps/web/static-copy/shims.
 */
import { join } from 'node:path';
import { build, type Plugin } from 'esbuild';
import { root, webDir } from '../site/bundle';

const staticDir = join(webDir, 'static-copy');

/**
 * Leaves out zod's translations of its error messages, about 260 KB that `import { z }` pulls in
 * as `z.locales`. Nothing here reads that, and zod imports English on its own. If zod reaches the
 * output and the translations were not left out (an upgrade may move the file), the build fails.
 * A bundle without zod has nothing to leave out and passes. Today every bundle has it, even the
 * worker with the API closed.
 */
export function englishOnlyZod(list = /[\\/]zod[\\/]v4[\\/]locales[\\/]index\.js$/): Plugin {
  return {
    name: 'english-only-zod',
    setup(b) {
      b.initialOptions.metafile = true;
      let emptied = false;
      b.onLoad({ filter: list }, () => {
        emptied = true;
        return { contents: 'export {};' };
      });
      b.onEnd(({ metafile }) => {
        const zod = Object.values(metafile?.outputs ?? {})
          .flatMap((output) => Object.entries(output.inputs))
          .filter(([path, { bytesInOutput }]) => bytesInOutput > 0 && /[\\/]zod[\\/]/.test(path))
          .map(([path]) => path);
        const translated = zod.filter((path) => /[\\/]locales[\\/](?!(en|index)\.js$)/.test(path));
        if (translated.length > 0 || (zod.length > 0 && !emptied))
          throw new Error(
            `zod's translations are not left out of the bundle (${translated.length} found). Point englishOnlyZod in scripts/static/client-bundle.ts at zod's list of locales.`,
          );
      });
    },
  };
}

export async function bundleClient(outdir: string): Promise<void> {
  const shim = (name: string) => join(staticDir, 'shims', name);
  await build({
    entryPoints: ['client.tsx', 'page.ts', 'profile-sections.tsx'].map((name) =>
      join(staticDir, name),
    ),
    outdir,
    bundle: true,
    splitting: true,
    // Named after their content, so build.ts lets browsers keep this folder for a year. The entry
    // files keep fixed names and must stay outside it.
    chunkNames: 'chunks/[name]-[hash]',
    format: 'esm',
    minify: true,
    jsx: 'automatic',
    tsconfig: join(webDir, 'tsconfig.json'),
    inject: [join(staticDir, 'buffer.js')],
    define: {
      'process.env.NODE_ENV': '"production"',
      'process.env.NEXT_PUBLIC_CIVIC_LEDGER_STATIC': '"1"',
      'process.env.NEXT_PUBLIC_CIVIC_LEDGER_SNAPSHOT': '"1"',
      'process.env.NEXT_PUBLIC_CIVIC_LEDGER_DEMO': '""',
      'process.env.NEXT_PUBLIC_TABULIST_API': JSON.stringify(
        process.env.NEXT_PUBLIC_TABULIST_API ?? '',
      ),
      'process.env.NEXT_PUBLIC_CIVIC_LEDGER_SNAPSHOT_AT': JSON.stringify(
        process.env.STATIC_SNAPSHOT_AT ?? '',
      ),
    },
    alias: {
      '@civic-ledger/core/search': join(root, 'packages', 'core', 'src', 'search', 'index.ts'),
      '@civic-ledger/core': shim('core.ts'),
      '@civic-ledger/db': join(root, 'packages', 'db', 'src', 'schema', 'index.ts'),
      'next/link': shim('link.tsx'),
      'next/navigation': shim('navigation.ts'),
      'node:zlib': shim('zlib.ts'),
    },
    plugins: [
      englishOnlyZod(),
      {
        name: 'static-stubs',
        setup(b) {
          // Pages import it as `@/server/capabilities`, its server-side neighbours relatively.
          b.onResolve({ filter: /(^@\/server\/|^\.\/)capabilities$/ }, (args) =>
            args.path.startsWith('@/') || args.importer.startsWith(join(webDir, 'src', 'server'))
              ? { path: shim('capabilities.ts') }
              : undefined,
          );
          b.onResolve({ filter: /^\.\/directory-photos$/ }, () => ({
            path: shim('directory-photos.ts'),
          }));
          b.onResolve({ filter: /^server-only$/ }, () => ({ path: 'none', namespace: 'empty' }));
          b.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: '' }));
        },
      },
    ],
  });
}

/** The host's one script, bundled so the upload needs no build step. */
export async function bundleWorker(
  outfile: string,
  variants: Record<string, string>,
  publicApi: boolean,
): Promise<void> {
  await build({
    entryPoints: [join(staticDir, 'worker.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    minify: true,
    target: 'es2024',
    define: { VARIANTS: JSON.stringify(variants), PUBLIC_API: String(publicApi) },
    alias: { '@civic-ledger/core': join(staticDir, 'shims', 'core.ts') },
    plugins: [englishOnlyZod()],
  });
}
