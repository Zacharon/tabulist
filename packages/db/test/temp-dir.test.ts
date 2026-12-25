import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import setup from '../../../vitest.temp-dir';
import { TEMPLATE_DIR_ENV } from '../src/testing';

let shared: string;
beforeEach(() => {
  shared = mkdtempSync(join(tmpdir(), 'tabulist-temp-dir-'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(shared, { recursive: true, force: true });
});
const useTemp = (path: string) => {
  for (const name of ['TMPDIR', 'TEMP', 'TMP']) vi.stubEnv(name, path);
};

it('deletes only its own folder, and removes links in it without following them', () => {
  const target = join(shared, 'target');
  mkdirSync(target);
  writeFileSync(join(target, 'keep.txt'), 'kept');
  // Things that look like a run from long ago: a folder, a link and a plain file.
  mkdirSync(join(shared, 'tabulist-test-run-folder'));
  symlinkSync(target, join(shared, 'tabulist-test-run-link'), 'junction');
  writeFileSync(join(shared, 'tabulist-test-run-file'), '');
  const others = readdirSync(shared).sort();
  for (const name of others) utimesSync(join(shared, name), 0, 0);

  useTemp(shared);
  const teardown = setup();
  const own = tmpdir();
  expect(readdirSync(shared)).toHaveLength(others.length + 1);
  mkdirSync(join(own, 'nested'));
  symlinkSync(target, join(own, 'nested', 'link'), 'junction');
  teardown();

  expect(existsSync(own)).toBe(false);
  expect(readdirSync(shared).sort()).toEqual(others);
  expect(readFileSync(join(target, 'keep.txt'), 'utf8')).toBe('kept');
});

it.each([undefined, '', 'custom'])('puts every variable back when the template is %j', (value) => {
  useTemp(shared);
  vi.stubEnv(TEMPLATE_DIR_ENV, value && join(shared, value));
  const teardown = setup();
  expect(process.env[TEMPLATE_DIR_ENV]).toBe(join(shared, value || 'tabulist-test-db'));
  teardown();
  expect(process.env[TEMPLATE_DIR_ENV]).toBe(value && join(shared, value));
  expect(tmpdir()).toBe(shared);
});

it('makes a relative temporary folder absolute, so tests can change directory', () => {
  const path = relative(process.cwd(), shared);
  if (isAbsolute(path)) return; // Another drive on Windows has no relative path.
  useTemp(path);
  const teardown = setup();
  expect(isAbsolute(tmpdir())).toBe(true);
  expect(isAbsolute(process.env[TEMPLATE_DIR_ENV] ?? '')).toBe(true);
  teardown();
  expect(readdirSync(shared)).toEqual([]);
});
