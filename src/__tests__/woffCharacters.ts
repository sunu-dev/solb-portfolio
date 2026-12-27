import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

/** Characters mapped by a WOFF 1.0 font's cmap (formats 4 and 12). */
export function woffCharacters(path: string): Set<number> {
  const woff = readFileSync(path);
  if (woff.toString('latin1', 0, 4) !== 'wOFF') throw new Error(`${path} is not a WOFF 1.0 file`);
  let cmap: Buffer | undefined;
  for (let i = 0; i < woff.readUInt16BE(12); i++) {
    const entry = 44 + i * 20;
    if (woff.toString('latin1', entry, entry + 4) !== 'cmap') continue;
    const offset = woff.readUInt32BE(entry + 4), compressed = woff.readUInt32BE(entry + 8), original = woff.readUInt32BE(entry + 12);
    const data = woff.subarray(offset, offset + compressed);
    cmap = compressed < original ? inflateSync(data) : Buffer.from(data);
  }
  if (!cmap) throw new Error('cmap table missing');
  const characters = new Set<number>();
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const table = cmap.readUInt32BE(4 + i * 8 + 4);
    const format = cmap.readUInt16BE(table);
    if (format === 4) {
      const segments = cmap.readUInt16BE(table + 6) / 2;
      for (let s = 0; s < segments; s++) {
        const end = cmap.readUInt16BE(table + 14 + s * 2);
        const start = cmap.readUInt16BE(table + 16 + segments * 2 + s * 2);
        for (let code = start; code <= end && code !== 0xffff; code++) characters.add(code);
      }
    } else if (format === 12) {
      for (let g = 0; g < cmap.readUInt32BE(table + 12); g++) {
        const group = table + 16 + g * 12;
        for (let code = cmap.readUInt32BE(group); code <= cmap.readUInt32BE(group + 4); code++) characters.add(code);
      }
    }
  }
  return characters;
}
