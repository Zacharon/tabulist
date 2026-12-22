import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  fileRoom,
  LOW_ROOM_AT,
  MAX_FILE_BYTES,
  MAX_FILES,
  roomText,
  savedFiles,
} from '../../../scripts/static/file-room';

const pages = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ path: `people/member-${i}.html`, bytes: 1 }));

describe('static copy: room under the free plan', () => {
  it('uses the limits Cloudflare documents for the free plan', () => {
    expect([MAX_FILES, MAX_FILE_BYTES]).toEqual([20_000, 26_214_400]);
  });

  it('says room is low before it runs out, and stops only past the limit', () => {
    expect(fileRoom(pages(LOW_ROOM_AT)).state).toBe('ok');
    expect(fileRoom(pages(LOW_ROOM_AT + 1)).state).toBe('low');
    expect(fileRoom(pages(MAX_FILES))).toMatchObject({ state: 'low', left: 0 });
    expect(fileRoom(pages(MAX_FILES + 1)).state).toBe('over');
  });

  it('names a file that is too large on its own', () => {
    const files = [
      { path: 'data/v1/votes.txt', bytes: MAX_FILE_BYTES + 1 },
      { path: 'index.html', bytes: MAX_FILE_BYTES },
    ];
    expect(fileRoom(files).tooLarge).toEqual(['data/v1/votes.txt']);
  });

  it('counts every saved file and says what they are, largest group first', () => {
    const dist = mkdtempSync(join(tmpdir(), 'file-room-'));
    try {
      for (const path of [
        'index.html',
        'people/ada.html',
        'people/bo.html',
        'people/cy.html',
        'people/ada/portrait',
        '_v/abc.html',
        '_v/def.html',
        'data/v1/votes.txt',
        'data/v1/people/ada.json',
        'state/wi.html',
        'state/wi/card.png',
      ]) {
        mkdirSync(dirname(join(dist, path)), { recursive: true });
        writeFileSync(join(dist, path), 'x');
      }
      const room = fileRoom(savedFiles(dist));
      expect(room.total).toBe(11);
      expect(room.groups[0]).toEqual(['member pages', 3]);
      expect(Object.fromEntries(room.groups)).toEqual({
        'member pages': 3,
        'filtered pages': 2,
        state: 2,
        portraits: 1,
        'data/v1': 1,
        'data/v1/people': 1,
        'single files': 1,
      });
      expect(roomText(room)).toContain('11 of 20000 files, room for 19989 more');
    } finally {
      rmSync(dist, { recursive: true, force: true });
    }
  });
});
