/**
 * PNG and JPEG decoding to grayscale (`Gray`) for diagram images in EPUB books (`epub.ts`). PNG uses
 * Node's zlib; JPEG uses Mozilla pdf.js's decoder (Apache-2.0, `legacy/image_decoders`), already bundled
 * in the app for PDFs. Unsupported formats (GIF, SVG, interlaced PNG...) return `null`.
 */
import zlib from 'node:zlib';
import type { Gray } from './vision.ts';

/** Maximum decoded image width/height (larger images are photos, not diagrams). */
const MAX_SIDE = 6000;

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function isPng(b: Uint8Array): boolean {
  return b.length > 8 && Buffer.from(b.buffer, b.byteOffset, 8).equals(PNG_SIG);
}

export function isJpeg(b: Uint8Array): boolean {
  return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

/** Dimensions of a PNG or JPEG image without full decoding (from IHDR or SOF). */
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (isPng(b)) return b.length >= 24 ? { w: v.getUint32(16), h: v.getUint32(20) } : null;
  if (!isJpeg(b)) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) {
      i++;
      continue;
    }
    // SOF0-SOF15 (excluding DHT, JPG, DAC)
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: v.getUint16(i + 7), h: v.getUint16(i + 5) };
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7)) {
      i += 2;
      continue;
    }
    i += 2 + v.getUint16(i + 2);
  }
  return null;
}

/** PNG (all color types, 1-16 bit, non-interlaced) to grayscale; transparency composited over white. */
export function decodePng(b: Uint8Array): Gray | null {
  if (!isPng(b)) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let w = 0;
  let h = 0;
  let depth = 0;
  let type = 0;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  for (let i = 8; i + 8 <= b.length; ) {
    const len = v.getUint32(i);
    const name = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
    const data = b.subarray(i + 8, i + 8 + len);
    if (name === 'IHDR') {
      w = v.getUint32(i + 8);
      h = v.getUint32(i + 12);
      depth = b[i + 16];
      type = b[i + 17];
      interlace = b[i + 20];
    } else if (name === 'PLTE') palette = data;
    else if (name === 'tRNS') trns = data;
    else if (name === 'IDAT') idat.push(data);
    else if (name === 'IEND') break;
    i += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!w || !h || w > MAX_SIDE || h > MAX_SIDE || !channels || interlace || ![1, 2, 4, 8, 16].includes(depth)) return null;
  const bits = channels * depth;
  const bpp = Math.max(1, bits >> 3);
  const stride = Math.ceil((w * bits) / 8);
  let raw: Buffer;
  try {
    raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * h + 1 });
  } catch {
    return null;
  }
  if (raw.length < (stride + 1) * h) return null;
  // scanline filters (PNG 9.2)
  const rows = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const o = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? rows[o + x - bpp] : 0;
      const up = y ? rows[o - stride + x] : 0;
      const c = y && x >= bpp ? rows[o - stride + x - bpp] : 0;
      let p = src[x];
      if (f === 1) p += a;
      else if (f === 2) p += up;
      else if (f === 3) p += (a + up) >> 1;
      else if (f === 4) {
        const pa = Math.abs(up - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + up - 2 * c);
        p += pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
      rows[o + x] = p & 255;
    }
  }
  // single sample (channel k of pixel x) in 0-255
  const max = (1 << Math.min(depth, 8)) - 1;
  const sample = (o: number, x: number, k: number): number => {
    if (depth === 16) return rows[o + (x * channels + k) * 2];
    if (depth === 8) return rows[o + x * channels + k];
    const bit = (x * channels + k) * depth;
    return ((rows[o + (bit >> 3)] >> (8 - depth - (bit & 7))) & max) * (type === 3 ? 1 : 255 / max);
  };
  const lum = (r: number, g: number, bl: number) => (r * 299 + g * 587 + bl * 114) / 1000;
  const px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * stride;
    for (let x = 0; x < w; x++) {
      let g: number;
      let alpha = 255;
      if (type === 3) {
        const k = sample(o, x, 0);
        g = palette ? lum(palette[k * 3], palette[k * 3 + 1], palette[k * 3 + 2]) : 255;
        if (trns && k < trns.length) alpha = trns[k];
      } else if (type === 0 || type === 4) {
        g = sample(o, x, 0);
        if (type === 4) alpha = sample(o, x, 1);
      } else {
        g = lum(sample(o, x, 0), sample(o, x, 1), sample(o, x, 2));
        if (type === 6) alpha = sample(o, x, 3);
      }
      px[y * w + x] = Math.round((g * alpha + 255 * (255 - alpha)) / 255);
    }
  }
  return { w, h, px };
}

interface JpegDecoder {
  width: number;
  height: number;
  parse(data: Uint8Array): void;
  getData(o: { width: number; height: number; forceRGB?: boolean }): Uint8Array | Uint8ClampedArray;
}
let JpegImage: (new () => JpegDecoder) | null = null;

/** JPEG to grayscale using pdf.js's decoder (loaded lazily when needed). */
export async function decodeJpeg(b: Uint8Array): Promise<Gray | null> {
  if (!isJpeg(b)) return null;
  const size = imageSize(b);
  if (!size || size.w > MAX_SIDE || size.h > MAX_SIDE) return null;
  if (!JpegImage) {
    // (no types in the package: keep module name in a variable)
    const spec = 'pdfjs-dist/legacy/image_decoders/pdf.image_decoders.mjs';
    JpegImage = ((await import(spec)) as { JpegImage: new () => JpegDecoder }).JpegImage;
  }
  try {
    const j = new JpegImage();
    j.parse(b);
    const { width: w, height: h } = j;
    const rgb = j.getData({ width: w, height: h, forceRGB: true });
    if (rgb.length < w * h * 3) return null;
    const px = new Uint8Array(w * h);
    for (let i = 0, k = 0; i < px.length; i++, k += 3) px[i] = (rgb[k] * 299 + rgb[k + 1] * 587 + rgb[k + 2] * 114) / 1000;
    return { w, h, px };
  } catch {
    return null;
  }
}

/** PNG or JPEG to grayscale; other formats, corrupted files, or oversized images return `null`. */
export async function decodeImage(b: Uint8Array): Promise<Gray | null> {
  if (isPng(b)) return decodePng(b);
  if (isJpeg(b)) return decodeJpeg(b);
  return null;
}
