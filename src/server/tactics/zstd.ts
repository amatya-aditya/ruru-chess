/** Split a zstd file into frames (pzstd: multiple frames with skippable frames between them) for per-frame decompression. */
import fs from 'node:fs';

export const ZSTD_MAGIC = 0xfd2fb528;
/** Skippable frames: 0x184D2A50-0x184D2A5F (pzstd writes 0x184D2A50 with the next frame's size). */
const SKIP_MIN = 0x184d2a50;
const SKIP_MAX = 0x184d2a5f;

export interface FrameInfo {
  /** frame offset in the file */
  offset: number;
  /** compressed size in bytes */
  length: number;
  /** whether it is a skippable frame (metadata, not data) */
  skippable: boolean;
}

/** Read `len` bytes starting at `pos` (may return fewer at EOF). */
export type ByteReader = (pos: number, len: number) => Uint8Array;

const u32 = (b: Uint8Array, o: number): number => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/**
 * Size of the frame starting at `pos`: from the size field for skippable frames, or by reading
 * the zstd header and block headers (RFC 8878 §3.1.1). Returns -1 on EOF.
 */
export function frameLength(read: ByteReader, pos: number, size: number): { length: number; skippable: boolean } {
  if (pos + 8 > size) return { length: -1, skippable: false };
  const head = read(pos, 14);
  const magic = u32(head, 0);
  if (magic >= SKIP_MIN && magic <= SKIP_MAX) {
    const len = u32(head, 4);
    return { length: pos + 8 + len > size ? -1 : 8 + len, skippable: true };
  }
  if (magic !== ZSTD_MAGIC) throw new Error(`Άκυρο αρχείο zstd: άγνωστο frame στη θέση ${pos}`);
  const fhd = head[4];
  const fcsFlag = fhd >> 6;
  const single = (fhd >> 5) & 1;
  const checksum = (fhd >> 2) & 1;
  const didFlag = fhd & 3;
  if ((fhd >> 3) & 1) throw new Error('Άκυρο αρχείο zstd: δεσμευμένο bit στην κεφαλίδα');
  const headerSize = 1 + (single ? 0 : 1) + [0, 1, 2, 4][didFlag] + [single ? 1 : 0, 2, 4, 8][fcsFlag];
  let p = pos + 4 + headerSize;
  for (;;) {
    if (p + 3 > size) return { length: -1, skippable: false };
    const bh = read(p, 3);
    const h = bh[0] | (bh[1] << 8) | (bh[2] << 16);
    const last = h & 1;
    const type = (h >> 1) & 3;
    const bsize = h >>> 3;
    if (type === 3) throw new Error('Άκυρο αρχείο zstd: δεσμευμένος τύπος block');
    p += 3 + (type === 1 ? 1 : bsize);
    if (last) break;
  }
  if (checksum) p += 4;
  if (p > size) return { length: -1, skippable: false };
  return { length: p - pos, skippable: false };
}

/** All frames in a buffer (for tests and small files). Throws if the last frame is truncated. */
export function splitFrames(buf: Uint8Array): FrameInfo[] {
  const out: FrameInfo[] = [];
  const read: ByteReader = (pos, len) => buf.subarray(pos, Math.min(buf.length, pos + len));
  let pos = 0;
  while (pos < buf.length) {
    const f = frameLength(read, pos, buf.length);
    if (f.length < 0) throw new Error(`Κομμένο frame zstd στη θέση ${pos}`);
    out.push({ offset: pos, length: f.length, skippable: f.skippable });
    pos += f.length;
  }
  return out;
}

/**
 * File frames starting from `start` (for resuming imports) without reading the whole file:
 * only headers are read. Skippable frames are omitted.
 */
export function* fileFrames(file: string, start = 0): Generator<FrameInfo> {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    // small cache: block headers are up to 128 KB apart
    let cacheStart = -1;
    let cache = new Uint8Array(0);
    const read: ByteReader = (pos, len) => {
      if (cacheStart < 0 || pos < cacheStart || pos + len > cacheStart + cache.length) {
        const n = Math.max(len, 1 << 16);
        const b = Buffer.alloc(Math.min(n, Math.max(0, size - pos)));
        fs.readSync(fd, b, 0, b.length, pos);
        cache = b;
        cacheStart = pos;
      }
      return cache.subarray(pos - cacheStart, pos - cacheStart + len);
    };
    const magicAt = (p: number): number => (p + 4 <= size ? u32(read(p, 4), 0) : -1);
    const isFrame = (m: number): boolean => m === ZSTD_MAGIC || (m >= SKIP_MIN && m <= SKIP_MAX);
    let pos = start;
    // pzstd skippable frame gives the size of the next frame: skip without reading all blocks
    let hint = -1;
    while (pos < size) {
      if (hint > 0 && magicAt(pos) === ZSTD_MAGIC && (pos + hint === size || isFrame(magicAt(pos + hint)))) {
        yield { offset: pos, length: hint, skippable: false };
        pos += hint;
        hint = -1;
        continue;
      }
      const f = frameLength(read, pos, size);
      if (f.length < 0) throw new Error(`Κομμένο αρχείο zstd (θέση ${pos} από ${size})`);
      if (!f.skippable) yield { offset: pos, length: f.length, skippable: false };
      hint = f.skippable && f.length === 12 && magicAt(pos) === SKIP_MIN ? u32(read(pos, 12), 8) : -1;
      pos += f.length;
    }
  } finally {
    fs.closeSync(fd);
  }
}

/** Read a single frame from a file (into its own ArrayBuffer for zero-copy transfer to a worker). */
export function readFrame(file: string, f: Pick<FrameInfo, 'offset' | 'length'>): Buffer {
  const fd = fs.openSync(file, 'r');
  try {
    const b = Buffer.from(new ArrayBuffer(f.length));
    let got = 0;
    while (got < f.length) {
      const n = fs.readSync(fd, b, got, f.length - got, f.offset + got);
      if (n <= 0) throw new Error('Απρόσμενο τέλος αρχείου zstd');
      got += n;
    }
    return b;
  } finally {
    fs.closeSync(fd);
  }
}
