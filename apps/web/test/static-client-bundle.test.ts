import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { bundleClient } from '../../../scripts/static/client-bundle';

/** Browsers keep `/_static/chunks/` for a year, so a file with a fixed name must never be in it. */
it('puts exactly the files named after their content in the chunks folder', async () => {
  const outdir = mkdtempSync(join(tmpdir(), 'static-bundle-'));
  try {
    await bundleClient(outdir);
    expect(readdirSync(outdir).sort()).toEqual([
      'chunks',
      'client.js',
      'page.js',
      'profile-sections.js',
    ]);
    const chunks = readdirSync(join(outdir, 'chunks'));
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.filter((name) => !/-[A-Z0-9]{8}\.js$/.test(name))).toEqual([]);
  } finally {
    rmSync(outdir, { recursive: true, force: true });
  }
}, 60_000);
