/**
 * Bundles the browser code of the static copy: the search pages' own components, with their
 * server imports pointed at apps/web/static-copy/shims.
 */
import { join } from 'node:path';
import { build } from 'esbuild';
import { root, webDir } from '../site/bundle';

const staticDir = join(webDir, 'static-copy');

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
      '@civic-ledger/core': shim('core.ts'),
      '@civic-ledger/db': join(root, 'packages', 'db', 'src', 'schema', 'index.ts'),
      'next/link': shim('link.tsx'),
      'next/navigation': shim('navigation.ts'),
      'node:zlib': shim('zlib.ts'),
    },
    plugins: [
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
  });
}
