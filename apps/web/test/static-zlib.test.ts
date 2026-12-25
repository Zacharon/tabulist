import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Buffer as ShimBuffer, gunzipSync as shimGunzip } from '../static-copy/shims/zlib';

describe('static copy: decoding the bundled editions in the browser', () => {
  it('decodes every byte value, every padding length and non-ASCII text like Node', () => {
    const all = Uint8Array.from({ length: 256 }, (_, i) => i);
    for (const length of [0, 1, 2, 3, 256]) {
      const bytes = all.subarray(0, length);
      expect(ShimBuffer.from(Buffer.from(bytes).toString('base64'))).toEqual(bytes);
    }
    const text = 'Peña, Núñez – “Ørsted” 日本 🗳';
    const packed = gzipSync(text);
    expect(shimGunzip(ShimBuffer.from(packed.toString('base64'))).toString()).toBe(text);
  });
});
