import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pino from 'pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FetchPlan } from '../src/adapter';
import type { HttpDeps } from '../src/runtime/http';
import { MANIFEST_FILE, stageSnapshot } from '../src/runtime/snapshot';

/** Few files: one info line each. Many files: per-file lines at debug, a summary at info. */
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'cl-download-log-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

interface Line {
  level: number;
  msg: string;
  files?: number;
  bytes?: number;
  notModified?: number;
  total?: number;
  sha256?: string;
}
const INFO = 30;
const DEBUG = 20;

/** Serves a 4-byte body per URL, 304 when a validator is sent, 404 for `missing`. */
function server(missing?: string): HttpDeps {
  return {
    fetch: async (input, init) => {
      const url = String(input);
      if (missing && url.endsWith(missing)) return new Response('no', { status: 404 });
      if (new Headers(init?.headers).has('if-none-match')) {
        return new Response(null, { status: 304 });
      }
      return new Response(url.slice(-4), { status: 200, headers: { etag: '"v1"' } });
    },
    sleep: async () => undefined,
    random: () => 0,
  };
}

function stage(count: number, http = server()) {
  const lines: Line[] = [];
  const logger = pino(
    { level: 'debug' },
    { write: (text: string) => void lines.push(JSON.parse(text) as Line) },
  );
  const plan: FetchPlan = {
    source: 'member-photos',
    scope: { kind: 'all' },
    requests: Array.from({ length: count }, (_, i) => {
      const fileName = `${String(i).padStart(4, '0')}.jpg`;
      return { fileName, url: `https://example.org/${fileName}` };
    }),
  };
  const context = { rawDir: dir, logger, signal: new AbortController().signal };
  const at = (level: number) => lines.filter((line) => line.level === level);
  return { snapshot: stageSnapshot(plan, context, {}, 1, http), at };
}

describe('download log lines', () => {
  it('keeps one info line per file, with its hash, for a small set', async () => {
    const first = stage(99);
    const { files } = await first.snapshot;
    const lines = first.at(INFO);
    expect(lines.every((line) => line.msg === 'downloaded')).toBe(true);
    expect(lines.map((line) => line.sha256).sort()).toEqual(files.map((f) => f.sha256).sort());

    const again = stage(99);
    await again.snapshot;
    expect(again.at(INFO).map((line) => line.msg)).toEqual(
      Array(99).fill('not modified; reusing cached copy'),
    );
  });

  it('logs progress and one summary for a large set; hashes stay in the manifest', async () => {
    const first = stage(300);
    const snapshot = await first.snapshot;
    expect(first.at(INFO)).toMatchObject([
      { msg: 'download progress', files: 250, total: 300 },
      { msg: 'download complete', files: 300, bytes: 1200, notModified: 0, total: 300 },
    ]);
    expect(first.at(DEBUG).filter((line) => line.msg === 'downloaded')).toHaveLength(300);

    const manifest = JSON.parse(await readFile(join(snapshot.directory, MANIFEST_FILE), 'utf8'));
    expect(manifest.files).toHaveLength(300);
    expect(manifest.files.map((f: { sha256: string }) => f.sha256)).toEqual(
      snapshot.files.map((f) => f.sha256),
    );

    const again = stage(300);
    await again.snapshot;
    expect(again.at(INFO).at(-1)).toMatchObject({ files: 300, bytes: 1200, notModified: 300 });
    expect(again.at(INFO)).toHaveLength(2);
  });

  it('says how many files of a large set had completed when one fails', async () => {
    const run = stage(300, server('0120.jpg'));
    await expect(run.snapshot).rejects.toThrow('404');
    const [line, ...rest] = run.at(INFO);
    expect(rest).toEqual([]);
    expect(line).toMatchObject({ msg: 'download stopped', total: 300 });
    // The 120 files before it, plus at most the two that were in flight beside it.
    expect(line?.files).toBeGreaterThanOrEqual(118);
    expect(line?.files).toBeLessThanOrEqual(122);
  });
});
