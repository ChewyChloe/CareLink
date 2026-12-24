/**
 * Phones often write the index of an m4a (`moov`) after the sound. A speech server that reads the
 * upload as a stream cannot open such a file, so the index is moved to the front and its offsets
 * into the sound are shifted by the same amount. Anything unexpected is returned as it came.
 */
interface Box { type: string; start: number; size: number; head: number }

function boxes(b: Buffer, from: number, to: number): Box[] | null {
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = b.readUInt32BE(at);
    let head = 8;
    if (size === 1) {
      if (at + 16 > to) return null;
      size = Number(b.readBigUInt64BE(at + 8));
      head = 16;
    } else if (size === 0) size = to - at;
    if (size < head || at + size > to) return null;
    out.push({ type: b.toString('latin1', at + 4, at + 8), start: at, size, head });
    at += size;
  }
  return at === to ? out : null;
}

const HOLDERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);

function shiftOffsets(moov: Buffer, from: number, to: number, by: number): boolean {
  const inner = boxes(moov, from, to);
  if (!inner) return false;
  for (const x of inner) {
    const body = x.start + x.head;
    if (HOLDERS.has(x.type)) {
      if (!shiftOffsets(moov, body, x.start + x.size, by)) return false;
    } else if (x.type === 'stco' || x.type === 'co64') {
      const wide = x.type === 'co64';
      const n = moov.readUInt32BE(body + 4);
      if (body + 8 + n * (wide ? 8 : 4) > x.start + x.size) return false;
      for (let i = 0; i < n; i++) {
        if (wide) { const p = body + 8 + i * 8; moov.writeBigUInt64BE(moov.readBigUInt64BE(p) + BigInt(by), p); }
        else { const p = body + 8 + i * 4; moov.writeUInt32BE(moov.readUInt32BE(p) + by, p); }
      }
    }
  }
  return true;
}

export function mp4Faststart(b: Buffer): Buffer {
  try {
    const top = boxes(b, 0, b.length);
    if (!top || top[0]?.type !== 'ftyp') return b;
    const moovAt = top.findIndex((x) => x.type === 'moov');
    const mdatAt = top.findIndex((x) => x.type === 'mdat');
    if (moovAt < 0 || mdatAt < 0 || moovAt < mdatAt || top.some((x) => x.type === 'moof')) return b;
    const m = top[moovAt];
    const moov = Buffer.from(b.subarray(m.start, m.start + m.size));
    if (!shiftOffsets(moov, 0, moov.length, moov.length)) return b;
    const slice = (x: Box) => b.subarray(x.start, x.start + x.size);
    return Buffer.concat([slice(top[0]), moov, ...top.slice(1).filter((x) => x !== m).map(slice)]);
  } catch {
    return b;
  }
}
