import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DbHandle } from '@civic-ledger/db';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawSnapshot } from '../src/adapter';
import { ADAPTERS } from '../src/adapters/registry';
import { fecPipeRows } from '../src/parse/csv';
import { zipEntry } from '../src/parse/zip';
import type { HttpDeps } from '../src/runtime/http';
import { runIngest } from '../src/runtime/run';
import { FIXTURES, freshDb, ingestFixture, SCOPES, testRuntime } from './helpers';
import { writeZip, zipBuffer } from './support/zip';

/**
 * H3-05: FEC pas2 / IE parsing must stream (no whole-file arrays before the first record
 * is handed on), and downloads / decompression must stop at a byte cap with a failed
 * receipt instead of growing without bound.
 */
async function fecCopy(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'civic-bounded-'));
  await cp(join(FIXTURES, 'fec-bulk'), dir, { recursive: true });
  return dir;
}

const snapshotOf = (directory: string): RawSnapshot => ({
  source: 'fec-bulk',
  directory,
  files: [],
  upstream: {},
  checksum: 'test',
  retrievedAt: new Date(),
});

/** Kinds the FEC parser yielded before it threw. */
async function kindsBeforeError(directory: string): Promise<{ kinds: string[]; error: unknown }> {
  const kinds: string[] = [];
  try {
    for await (const record of ADAPTERS['fec-bulk'].parse(
      snapshotOf(directory),
      SCOPES['fec-bulk'],
    )) {
      const r = record as { kind: string; pas2?: unknown };
      kinds.push(r.kind === 'stats' && r.pas2 ? 'stats:pas2' : r.kind);
    }
  } catch (error) {
    return { kinds, error };
  }
  return { kinds, error: null };
}

async function firstPas2Line(): Promise<string> {
  let text = '';
  for await (const stream of zipEntry(join(FIXTURES, 'fec-bulk', 'pas226.zip'), 'itpas2.txt')) {
    for await (const chunk of stream) text += (chunk as Buffer).toString('latin1');
  }
  const [line] = text.split('\n');
  if (!line) throw new Error('empty pas2 fixture');
  return line;
}

describe('streaming FEC parse (H3-05)', () => {
  it('hands on pas2 rows before reading the whole pas2 file', async () => {
    const dir = await fecCopy();
    await writeZip(
      join(dir, 'pas226.zip'),
      'itpas2.txt',
      `${await firstPas2Line()}\nnot|enough|columns\n`,
    );
    const { kinds, error } = await kindsBeforeError(dir);
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toMatch(/expected 22 columns/);
    const lastSummary = kinds.lastIndexOf('summary');
    expect(lastSummary).toBeGreaterThanOrEqual(0);
    expect(kinds.length - 1 - lastSummary).toBeGreaterThan(0);
  });

  it('hands on independent-expenditure rows before reading the whole IE file', async () => {
    const dir = await fecCopy();
    const iePath = join(dir, 'independent_expenditure_2026.csv');
    const lines = (await readFile(iePath, 'utf8')).trimEnd().split('\n');
    await writeFile(iePath, `${lines.slice(0, 3).join('\n')}\na,b,c\n`);
    const { kinds, error } = await kindsBeforeError(dir);
    expect(error).toBeInstanceOf(Error);
    const afterPas2 = kinds.length - 1 - kinds.indexOf('stats:pas2');
    expect(kinds.indexOf('stats:pas2')).toBeGreaterThanOrEqual(0);
    expect(afterPas2).toBeGreaterThan(0);
  });
});

it('closes the zip file when a bad row stops the reading, and keeps the reason', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'civic-bounded-')), 'long.zip');
  // Random, so it stays longer than one 64 KiB read once compressed.
  await writeZip(path, 'long.txt', `${randomBytes(200_000).toString('hex')}\n`.repeat(2));
  const close = vi.spyOn(fs, 'close');
  try {
    const read = async () => {
      for await (const stream of zipEntry(path, 'long.txt', { maxBytes: 10_000_000 })) {
        for await (const _ of fecPipeRows(stream, 3));
      }
    };
    await expect(read()).rejects.toThrow(/expected 3 columns, got 1/);
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
  } finally {
    close.mockRestore();
  }
});

describe('byte caps (H3-05)', () => {
  let handle: DbHandle;
  beforeEach(async () => {
    handle = await freshDb();
  });
  afterEach(() => handle.close());

  it('fails a download that exceeds the per-file byte cap', async () => {
    const big = Buffer.alloc(4_096, 'x');
    const deps: HttpDeps = {
      fetch: async () => new Response(big, { status: 200 }),
      sleep: async () => {},
      random: () => 0,
    };
    const rt = await testRuntime(handle, { http: deps, limits: { maxDownloadBytes: 1_024 } });
    const receipt = await runIngest({ source: 'voteview', scope: SCOPES.voteview }, rt);
    expect(receipt.status).toBe('failed');
    expect(receipt.error).toMatch(/exceeds the 1024-byte download cap/);
  });

  it('fails a zip entry that inflates past the decompression cap', async () => {
    const rt = await testRuntime(handle, { limits: { maxDecompressedBytes: 200 } });
    await ingestFixture(rt, 'congress-legislators');
    const receipt = await ingestFixture(rt, 'fec-bulk');
    expect(receipt.status).toBe('failed');
    expect(receipt.error).toMatch(/exceeds the 200-byte decompression cap/);
  });

  it('writes a failed receipt when a zip turns out to be damaged part-way through', async () => {
    const rt = await testRuntime(handle);
    await ingestFixture(rt, 'congress-legislators');
    const dir = await fecCopy();
    const name = 'itpas2.txt';
    const line = `${await firstPas2Line()}\n`;
    const zip = zipBuffer(name, Buffer.from(line.repeat(50), 'latin1'));
    // The index at the end stays intact; the compressed data after the local header does not.
    zip.fill(0xff, 30 + name.length + 40, 30 + name.length + 60);
    await writeFile(join(dir, 'pas226.zip'), zip);
    const receipt = await ingestFixture(rt, 'fec-bulk', dir);
    expect(receipt.status).toBe('failed');
    expect(receipt.error).toMatch(/invalid|incorrect|too many bytes|not enough bytes/);
  });
});
