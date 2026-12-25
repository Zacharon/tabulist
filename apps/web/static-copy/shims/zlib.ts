/** `gunzipSync` and the one `Buffer.from(base64)` use in the bundled record editions. */
import { gunzipSync as inflate, strFromU8 } from 'fflate';

export const gunzipSync = (bytes: Uint8Array) => {
  const out = inflate(bytes);
  return { toString: () => strFromU8(out) };
};
export const Buffer = {
  /** A plain loop: `Uint8Array.from` with a callback is over ten times slower on these megabytes. */
  from: (base64: string) => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  },
};
