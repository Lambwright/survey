// Small zip reader (also opens .xlsx, which is a zip). The browser does the decompressing.
const utf8 = new TextDecoder();

// -> [{ name, size, encrypted, blob() }], folders left out. Throws if it isn't a zip.
export function zipEntries(buf) {
  const v = new DataView(buf);
  let end = buf.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip file');
  const out = [];
  let p = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Damaged zip file');
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), packed = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true), skip = v.getUint16(p + 30, true) + v.getUint16(p + 32, true), at = v.getUint32(p + 42, true);
    const name = utf8.decode(new Uint8Array(buf, p + 46, nameLen)).replaceAll('\\', '/');
    p += 46 + nameLen + skip;
    if (name.endsWith('/')) continue;
    out.push({
      name, size, encrypted: !!(flags & 1),
      async blob() {
        const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
        const data = new Blob([new Uint8Array(buf, start, packed)]);
        if (method === 0) return data;
        if (method !== 8) throw new Error('Unsupported zip compression');
        return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      },
    });
  }
  return out;
}
