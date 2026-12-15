/**
 * Text from a chess book PDF (Mozilla pdf.js, Apache-2.0): lines and paragraphs with per-span font metadata,
 * distinguishing the main line (usually bold), comments and variations, figurine piece symbols (often in a
 * dedicated font), headings (larger text), diagram captions, and page numbers. Each font's role is inferred
 * from its usage across the whole book, not from its font name.
 *
 * Pages without text (scanned) or with garbled text (fonts lacking ToUnicode) are read from their rendered
 * image: with the `ppocr.ts` reader if installed (also used for the whole book when its text has corrupted
 * moves), otherwise with Windows OCR (`ocr.ts`, Windows only); image diagrams are converted to positions
 * (`vision.ts`, `pieces.ts`). All coordinates are in page-display space (after rotation), with y pointing up.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { germanRuns, hasGermanPieceNotation } from '../../core/booknotation.ts';
import { DIGITAL_FIG_BASE, parseBook, type BookDiagram } from '../../core/bookparse.ts';
import { moveTokens, textWarning, type TextScan } from '../../core/bookquality.ts';
import { annotateDiagrams, findDiagrams, turnOf, type Item } from './diagrams.ts';
import { decideFigurines, figChar, lineWords, type Cand, type PLine, type PWord } from './figurines.ts';
import { SystemOcr, ocrRuntimeAvailable, type OcrPage, type OcrWord } from './ocr.ts';
import { findPpocr, PpOcr, type PpPack } from './ppocr.ts';
import type { Rect } from './layout.ts';
import { findDiagramNet, readDiagrams } from './diagramnet.ts';
import { retext } from './retext.ts';
import { findVlm, VlmOcr, type VlmPack } from './vlm.ts';
import { placements, readBoards, type BookBoards } from './pieces.ts';
import { symbolOf } from './symbols.ts';
import { boardCells, findBoards, readBmp, resize, turnMark, writeBmp, type BoardBox, type Cell, type Gray } from './vision.ts';

/** 'top': chapter main line, when the book also has a secondary (section) main line in another font */
export type FontRole = 'prose' | 'main' | 'top' | 'piece' | 'caption' | 'other';

export interface Seg {
  text: string;
  font: string;
  x: number;
  end: number;
}

export interface Line {
  page: number;
  x: number;
  y: number;
  size: number;
  segs: Seg[];
  /** diagram (chess font or image) at this "line" position */
  diagram?: BookDiagram;
}

/** Paragraph span with its role (main line or prose/variations). */
export interface Run {
  text: string;
  main: boolean;
  /** chapter main line (see FontRole 'top'): always also `main` */
  top?: boolean;
}

export interface Paragraph {
  page: number;
  /** indentation relative to the page's left margin */
  indent: number;
  /** heading (larger font size) */
  heading: boolean;
  /** diagram caption ("Position after: ...") */
  caption: boolean;
  runs: Run[];
  text: string;
  diagram?: BookDiagram;
  /** line centered on the page (e.g. section title, quote) */
  centered?: boolean;
  /** where each PDF line after the first starts (offsets in `text`): game headers as lines */
  lineStarts?: number[];
}

export interface PdfBook {
  title: string;
  author: string;
  pages: number;
  paragraphs: Paragraph[];
  /** font roles (for what was recognized) */
  fonts: Record<string, FontRole>;
  /** pages read with OCR */
  ocrPages: number;
  /** diagram images (indexed by `diagram.id`), for text-based correction */
  boards: BookBoards | null;
}

export interface ReadOptions {
  signal?: AbortSignal;
  /** reading progress (pdf.js) */
  onPage?: (page: number, pages: number) => void;
  /** OCR progress: pages completed out of those needed */
  onOcr?: (done: number, total: number) => void;
  /** during reading, per page: how usable the book text is so far (see `TextScan`) */
  onText?: (scan: TextScan) => void;
  /** OCR and diagram images (default: yes) */
  images?: boolean;
  /** only these pages (for testing, and the PDF viewer's "Import pages") */
  range?: [number, number];
  /**
   * Diagram images on every page with text, without puzzle-book cues in the text ("White to
   * move", coordinates): "Import pages" on a few puzzle pages, where cues are sparse or broken.
   */
  pictures?: boolean;
  /** reading model for scanned pages (`vlm.ts`): defaults to whichever is installed, `null` for none */
  vlm?: VlmPack | null;
  /** page image reader (`ppocr.ts`): defaults to whichever is installed, `null` for none */
  ppocr?: PpPack | null;
  /**
   * Testing ("digital twin"): each page is read from its image as rendered by Windows, as if it were
   * scanned, and the PDF text is ignored. This lets a digital book show how accurately the reader works.
   */
  asScan?: boolean;
  /** diagram position recognizer package (`diagramnet.ts`, path to `recognize.js`): defaults to whichever is installed, `null` for none */
  diagramNet?: string | null;
}

const MOVE_RE = /^(?:\d{1,3}\.(?:\.\.|…)?)?(?:O-O(?:-O)?|0-0(?:-0)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8](?:=?[QRBN])?)[+#]?[!?]*$/;
/** OCR move with a garbled piece symbol (".ig7", "l.d4", "2.f3", "6..ig5") */
const OCR_MOVE_RE = /^(?:[\dlIOS]{1,3}\.(?:\.\.?)?)?[^\s\d]{0,5}?[a-h]?x?[a-h][1-8][+#]?[!?]*$/;

let pdfjs: typeof import('pdfjs-dist/legacy/build/pdf.mjs') | null = null;

/** pdf.js is loaded only when needed; its canvas warnings (we do not need it) are silenced. */
async function loadPdfjs() {
  if (pdfjs) return pdfjs;
  const log = console.log;
  const warn = console.warn;
  const quiet = (f: (...a: unknown[]) => void) => (...a: unknown[]) => {
    if (typeof a[0] === 'string' && /^Warning: Cannot (load|polyfill)/.test(a[0])) return;
    f(...a);
  };
  console.log = quiet(log);
  console.warn = quiet(warn);
  try {
    pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  } finally {
    console.log = log;
    console.warn = warn;
  }
  return pdfjs;
}

const toSlash = (p: string) => p.split(path.sep).join('/');

/** The pdf.js directories for character maps, standard fonts, and JPX/JBIG2 decoders. */
export function pdfjsDir(): string {
  const req = createRequire(import.meta.url);
  return path.dirname(req.resolve('pdfjs-dist/package.json'));
}

/** pdf.js file-open errors, phrased for the user. */
function openError(e: unknown): Error {
  const name = (e as { name?: string } | null)?.name;
  if (name === 'PasswordException') return new Error('Το PDF έχει κωδικό. Άνοιξέ το, αποθήκευσέ το χωρίς κωδικό και δοκίμασε ξανά.');
  if (name === 'InvalidPDFException') return new Error('Το αρχείο δεν είναι έγκυρο PDF ή είναι κατεστραμμένο.');
  return new Error(`Το PDF δεν άνοιξε: ${(e as Error | null)?.message ?? String(e)}`);
}

type Mat = [number, number, number, number, number, number];
const mul = (m: Mat, n: Mat): Mat => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

/** Image on the page: in pixels, aligned to the displayed page, and its bounding box (y downward). */
interface OcrJob {
  page: number;
  view: Mat;
  pw: number;
  ph: number;
  scanned: boolean | 'auto';
  boards?: { items: Item[]; areas: Array<[number, number, number, number]> };
}

interface Frame {
  img: Gray;
  x0: number;
  y0: number;
  w: number;
  h: number;
}

/**
 * Exercise-book cue: diagram caption like "19. White to move", "Black to play", "Παίζει ο Λευκός" (short
 * phrase starting that way; not mid-sentence like "...allows White to play f4").
 */
const CUE_RE = /^\s*(?:\(?\d{1,4}[.)]?\s*)?(?:(?:white|black)\s+to\s+(?:move|play)\b|(?:παίζει|παίζουν)\s+(?:ο\s+|τα\s+)?(?:λευκ|μαύρ))[^.]{0,25}$/i;

/** Text quality of a page: normal, garbled (fonts without ToUnicode), or almost nothing. */
export function textQuality(items: Item[]): 'good' | 'garbage' | 'none' {
  const text = items.map((it) => it.str).join(' ').replace(/[\uE000-\uF8FF]/g, '');
  const chars = text.replace(/\s/g, '').length;
  if (chars < 30) return 'none';
  const control = (text.match(/[\u0000-\u0008\u000e-\u001f\uFFFD]/g) ?? []).length;
  const words = text.split(/\s+/).filter((w) => w.length > 1);
  const good = words.filter((w) => /^[("'“‘[]?(?:[A-Za-zÀ-ÿΑ-Ωα-ωά-ώ][a-zà-ÿα-ωά-ώ'’-]+|\d{1,4}[.,)]?|[KQRBN]?[a-h]?x?[a-h][1-8][+#!?]*)[)"'”’\].,;:!?]*$/.test(w)).length;
  return control > chars * 0.05 || good < words.length * 0.3 ? 'garbage' : 'good';
}

/** A decoded pdf.js image in grayscale. */
function grayOf(o: { width: number; height: number; kind?: number; data?: Uint8Array | Uint8ClampedArray }): Gray | null {
  const { width: w, height: h, data } = o;
  if (!data || !w || !h) return null;
  const px = new Uint8Array(w * h);
  if (o.kind === 1) {
    // 1 bit per pixel, 1 = white
    const stride = (w + 7) >> 3;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = (data[y * stride + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
  } else {
    const ch = Math.round(data.length / (w * h));
    if (ch < 1) return null;
    for (let k = 0; k < w * h; k++) px[k] = ch >= 3 ? (data[k * ch] * 77 + data[k * ch + 1] * 150 + data[k * ch + 2] * 29) >> 8 : data[k * ch];
  }
  return { w, h, px };
}

/**
 * The image on the page as displayed: its axes (from the transform matrix and page rotation)
 * are restored to horizontal/vertical, with flipping or 90° rotation where needed.
 */
function frameOf(img: Gray, ctm: Mat, view: Mat): Frame {
  const vec = (x: number, y: number): [number, number] => [view[0] * x + view[2] * y, view[1] * x + view[3] * y];
  const du = vec(ctm[0], ctm[1]);
  const dv = vec(-ctm[2], -ctm[3]);
  const { x0, y0, w, h } = imageRect(ctm, view);
  const horizontal = Math.abs(du[0]) >= Math.abs(du[1]);
  if (horizontal && du[0] > 0 && dv[1] > 0) return { img, x0, y0, w, h };
  const W = horizontal ? img.w : img.h;
  const H = horizontal ? img.h : img.w;
  const px = new Uint8Array(W * H);
  for (let v = 0; v < img.h; v++)
    for (let u = 0; u < img.w; u++) {
      let X: number;
      let Y: number;
      if (horizontal) {
        X = du[0] > 0 ? u : img.w - 1 - u;
        Y = dv[1] > 0 ? v : img.h - 1 - v;
      } else {
        Y = du[1] > 0 ? u : img.w - 1 - u;
        X = dv[0] > 0 ? v : img.h - 1 - v;
      }
      px[Y * W + X] = img.px[v * img.w + u];
    }
  return { img: { w: W, h: H, px }, x0, y0, w, h };
}

/** The bounding box of an image on the displayed page (pt, y downward). */
function imageRect(ctm: Mat, view: Mat): { x0: number; y0: number; w: number; h: number } {
  const pt = (s: number, t: number): [number, number] => {
    const x = ctm[0] * s + ctm[2] * t + ctm[4];
    const y = ctm[1] * s + ctm[3] * t + ctm[5];
    return [view[0] * x + view[2] * y + view[4], view[1] * x + view[3] * y + view[5]];
  };
  const corners = [pt(0, 0), pt(1, 0), pt(0, 1), pt(1, 1)];
  const x0 = Math.min(...corners.map((c) => c[0]));
  const y0 = Math.min(...corners.map((c) => c[1]));
  return { x0, y0, w: Math.max(...corners.map((c) => c[0])) - x0, h: Math.max(...corners.map((c) => c[1])) - y0 };
}

/** Images on a page (pdf.js) with their transform matrix; images inside forms (XObject) as well. */
async function pageImages(lib: NonNullable<typeof pdfjs>, page: Awaited<ReturnType<Awaited<ReturnType<NonNullable<typeof pdfjs>['getDocument']>['promise']>['getPage']>>): Promise<Array<{ ctm: Mat; get: () => Promise<Gray | null> }>> {
  const ops = await page.getOperatorList();
  const { OPS } = lib;
  const out: Array<{ ctm: Mat; get: () => Promise<Gray | null> }> = [];
  let ctm: Mat = [1, 0, 0, 1, 0, 0];
  const stack: Mat[] = [];
  const obj = (id: string) =>
    new Promise<Gray | null>((resolve) => {
      const store = id.startsWith('g_') ? page.commonObjs : page.objs;
      try {
        store.get(id, (o: unknown) => resolve(o ? grayOf(o as never) : null));
      } catch {
        resolve(null);
      }
      setTimeout(() => resolve(null), 20000).unref();
    });
  for (let i = 0; i < ops.fnArray.length; i++) {
    const f = ops.fnArray[i];
    const a = ops.argsArray[i] as unknown[];
    if (f === OPS.save) stack.push(ctm);
    else if (f === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (f === OPS.transform) ctm = mul(ctm, a as Mat);
    else if (f === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      if (Array.isArray(a[0]) && a[0].length === 6) ctm = mul(ctm, a[0] as Mat);
    } else if (f === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (f === OPS.paintImageXObject) {
      const id = String(a[0]);
      out.push({ ctm, get: () => obj(id) });
    } else if (f === OPS.paintInlineImageXObject) {
      const o = a[0] as never;
      out.push({ ctm, get: async () => grayOf(o) });
    }
  }
  return out;
}

/** The "font" of image-based symbols: piece role, inheriting the role of the adjacent move. */
export const SYMBOL_FONT = '#symbol';

/**
 * Annotation symbols on a page that are small inline images (see symbols.ts), as text
 * spans at their position (image bottom aligned to the text baseline).
 */
async function symbolItems(lib: NonNullable<typeof pdfjs>, page: Parameters<typeof pageImages>[1], view: Mat, pageH: number): Promise<Item[]> {
  const out: Item[] = [];
  const cache = new Map<string, string | null>();
  for (const im of await pageImages(lib, page)) {
    const m = im.ctm;
    const sx = Math.hypot(m[0], m[1]);
    const sy = Math.hypot(m[2], m[3]);
    // at letter size (not diagrams, rules, or backgrounds)
    if (sx < 3 || sy < 3 || sx > 30 || sy > 30) continue;
    const g = await im.get();
    if (!g) continue;
    const fr = frameOf(g, m, view);
    const key = `${fr.img.w}x${fr.img.h}:${Buffer.from(fr.img.px).toString('base64')}`;
    let sym = cache.get(key);
    if (sym === undefined) cache.set(key, (sym = symbolOf(fr.img)));
    if (!sym) continue;
    out.push({ str: sym, x: fr.x0, y: pageH - (fr.y0 + fr.h), w: fr.w, size: fr.h, font: SYMBOL_FONT });
  }
  return out;
}

/** Moves missed by OCR: consecutive move numbers with nothing in between ("5 6 Bg5", "8 9 h6"). */
export function missingMoves(o: OcrPage): boolean {
  for (const l of o.lines) {
    const t = l.map((w) => w.text).join(' ');
    for (const m of t.matchAll(/(?:^|\s)(\d{1,3})\s+(\d{1,3})(?=\s|$)/g)) if (Number(m[2]) === Number(m[1]) + 1) return true;
  }
  return false;
}

/** Second-pass OCR words missing from the first pass (no overlap on the same line). */
export function mergeWords(a: Item[], b: Item[]): Item[] {
  const out = [...a];
  for (const w of b) if (!a.some((o) => Math.abs(o.y - w.y) < 0.6 * Math.max(o.size, w.size) && o.x < w.x + w.w && w.x < o.x + o.w)) out.push(w);
  return out;
}

/** move (or move number) as returned by OCR, for words re-read in gaps */
const OCR_MOVE_WORD_RE = /^(?:\d{1,3}\.{0,3}|[^\s\d]{0,3}[a-h]?x?[a-h][1-8lIS?][+#!?]*|[0O]-[0O](?:-[0O])?[+#!?]*)$/;

/**
 * Ink regions missed by OCR on move lines: gaps between words (and slightly before the
 * first word, up to the column edge), in image coordinates.
 */
export function inkGaps(img: Gray, lines: OcrWord[][]): Array<{ x0: number; y0: number; x1: number; y1: number }> {
  const ink = (x0: number, y0: number, x1: number, y1: number) => {
    let n = 0;
    for (let y = Math.max(0, y0); y < Math.min(img.h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(img.w, x1); x++) if (img.px[y * img.w + x] < 110) n++;
    return n / Math.max(1, (x1 - x0) * (y1 - y0));
  };
  const firsts = lines.map((l) => Math.min(...l.map((w) => w.x)));
  const gaps: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
  lines.forEach((l, i) => {
    const ws = [...l].sort((a, b) => a.x - b.x);
    if (!ws.length || !/\d|[a-h][1-8]/.test(ws.map((w) => w.text).join(' '))) return;
    const top = Math.min(...ws.map((w) => w.y));
    const bot = Math.max(...ws.map((w) => w.y + w.h));
    const h = bot - top;
    if (h < 4) return;
    const near = firsts.slice(Math.max(0, i - 3), i + 4).filter((x) => x < ws[0].x && ws[0].x - x < 8 * h);
    const spans: Array<[number, number]> = [[near.length ? Math.min(...near) : ws[0].x, ws[0].x]];
    for (let k = 0; k + 1 < ws.length; k++) spans.push([ws[k].x + ws[k].w, ws[k + 1].x]);
    for (const [a, b] of spans) if (b - a >= 0.9 * h && ink(a + 2, top, b - 2, bot) >= 0.04) gaps.push({ x0: Math.round(a), y0: Math.max(0, Math.round(top) - 2), x1: Math.round(b), y1: Math.min(img.h, Math.round(bot) + 2) });
  });
  return gaps;
}

/**
 * Windows OCR skips entire words (figurine moves, even "f4", "0-0-0"), yet often reads them
 * in isolation: each ink gap (`inkGaps`) cropped, upscaled ×3, and run through its own OCR ("♘c3 ♘c6", "0-0-0 ♗d7";
 * stacked into a single image, OCR misses most of them). Only moves are kept, in image coordinates.
 */
async function gapWords(ocr: SystemOcr, page: number, img: Gray, lines: OcrWord[][], prefix: string): Promise<OcrWord[]> {
  const pad = 16;
  const out: OcrWord[] = [];
  const gaps = inkGaps(img, lines).slice(0, 60);
  let n = 0;
  for (const g of gaps) {
    const cw = g.x1 - g.x0;
    const ch = g.y1 - g.y0;
    const c: Gray = { w: cw, h: ch, px: new Uint8Array(cw * ch) };
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) c.px[y * cw + x] = img.px[(g.y0 + y) * img.w + g.x0 + x];
    // at a different scale if nothing comes back (OCR is sensitive to font size)
    // (and thresholded black-and-white when nothing comes back: blurry symbols on scanned pages)
    for (const [k, bin] of [[3, false], [2, false], [4, false], [3, true]] as const) {
      let big = resize(c, cw * k, ch * k);
      if (bin) big = { ...big, px: big.px.map((v) => (v < 150 ? 0 : 255)) };
      const sheet: Gray = { w: big.w + 2 * pad, h: big.h + 2 * pad, px: new Uint8Array((big.w + 2 * pad) * (big.h + 2 * pad)).fill(255) };
      for (let y = 0; y < big.h; y++) sheet.px.set(big.px.subarray(y * big.w, (y + 1) * big.w), (y + pad) * sheet.w + pad);
      // (dedicated file: PowerShell may still hold a lock on the previous one)
      const bmp = `${prefix}${n++}.bmp`;
      fs.writeFileSync(bmp, writeBmp(sheet));
      const res = await ocr.ocr(page, bmp);
      fs.rmSync(bmp, { force: true });
      const found = (res.lines ?? []).flat().filter((w) => OCR_MOVE_WORD_RE.test(w.text.replace(/[.,;:)]+$/, '')));
      for (const w of found) out.push({ text: w.text, x: g.x0 + (w.x - pad) / k, y: g.y0 + (w.y - pad) / k, w: w.w / k, h: w.h / k });
      if (found.length) break;
    }
  }
  return out;
}

/** OCR words into text spans: one line sharing a baseline, sized from the height of its words. */
export function ocrItems(o: OcrPage, fr: Frame, pageH: number, skip: (x: number, y: number) => boolean, padded = false): Item[] {
  const sx = fr.w / o.w;
  const sy = fr.h / o.h;
  const items: Item[] = [];
  for (const line of o.lines) {
    if (!line.length) continue;
    // board masks include a coordinate margin: keep an explicit short side-to-move caption
    const captionText = line.map((w) => w.text).join(' ').trim();
    const turnCaption = captionText.length <= 100 && /^(?:white|black)\s*(?:\(\s*)?to\s*(?:[-–—]\s*)?(?:move|play)\b/i.test(captionText) && turnOf(captionText) !== null;
    const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
    const base = med(line.map((w) => w.y + w.h));
    // font size: line height (from the top of the tallest letter to the bottom of the lowest)
    const size = (Math.max(...line.map((w) => w.y + w.h)) - Math.min(...line.map((w) => w.y))) * 0.8 * sy;
    for (const w of line) {
      const x = fr.x0 + w.x * sx;
      const top = fr.y0 + w.y * sy;
      if (!turnCaption && skip(x + (w.w * sx) / 2, top + (w.h * sy) / 2)) continue;
      // in Apple Vision, word bounding boxes have padding and may touch, so word spacing is preserved explicitly
      items.push(
        padded
          ? { str: `${w.text} `, x, y: pageH - (fr.y0 + base * sy), w: w.w * sx, size, font: 'ocr', systemOcr: true }
          : { str: w.text, x, y: pageH - (fr.y0 + base * sy), w: w.w * sx, size, font: 'ocr' },
      );
    }
  }
  return items;
}

/** An image-reader page awaiting the book-wide piece-symbol decision. */
export interface PpHeld {
  job: OcrJob;
  /** page image in page coordinates, and its dimensions in pixels */
  fr: { x0: number; y0: number; w: number; h: number };
  iw: number;
  ih: number;
  /** column cells of the page layout in reading order (image pixels, `layout.ts`) */
  cells?: Rect[];
  boards: { items: Item[]; areas: Array<[number, number, number, number]> };
  /** per line: its words and font size (pixels) */
  words: PWord[][];
  ems: number[];
  /** per line: size excluding descenders below the baseline (parentheses, brackets, g, p, y) */
  baseEms?: number[];
  /** per line: the size without the glyphs of candidate piece symbols (`PLine.figEm`) */
  figEms?: number[];
  /** per line: its baseline (pixels), computed from its glyphs (`lineBase`) */
  bases?: number[];
  /** lines with candidate piece symbols */
  pending: Array<{ li: number; l: PLine }>;
}

/**
 * Baseline of an image-reader line (image pixels): the median bottom edge of its glyphs.
 * Word bounding boxes do not work for this: a word with a parenthesis or g, p, y extends lower,
 * and on a move line those are often half the words ("2.b5 g4+ 3.♔e2 (3.♔e3 ♔g5 4.f3 g3").
 */
export function lineBase(l: PLine): number {
  const maxH = l.glyphs.reduce((m, g) => Math.max(m, g.y1 - g.y0), 0);
  // ignore tiny isolated components (e.g. crown dots on ♕/♘, periods, hyphens) that pulled the
  // median upward on short moves ("♕e8", "♘f6", "♕e2!") and split them onto a separate line before White's
  const main = maxH > 0 ? l.glyphs.filter((g) => g.y1 - g.y0 >= maxH * 0.4) : l.glyphs;
  const bottoms = (main.length ? main : l.glyphs).map((g) => g.y1).sort((p, q) => p - q);
  return bottoms.length ? l.box.y0 + bottoms[bottoms.length >> 1] + 1 : NaN;
}

/** minimum text lines (outside boards) for the page median to be reliable */
const MIN_BODY_LINES = 8;

/** line consisting solely of board coordinates ("a c e g", "g", "1 2 3") */
const isCoordLine = (line: PWord[]) => line.length > 0 && line.every((w) => /^(?:[a-h]+|[1-8]+)$/i.test(w.text));

/** Word inside a board region on the page (pieces/coordinates, not page prose). */
function wordInBoard(h: PpHeld, w: PWord, coord = false, moves = false): boolean {
  if (!h.boards.areas.length || !h.iw || !h.ih) return false;
  const sx = h.fr.w / h.iw;
  const sy = h.fr.h / h.ih;
  const x = h.fr.x0 + ((w.x0 + w.x1) / 2) * sx;
  const y = h.fr.y0 + ((w.y0 + w.y1) / 2) * sy;
  // (each board region has a margin for its coordinates: only short words and coordinate rows
  // are dropped there. A move line flush under the diagram, "16.♘f3 ♘e3 17.♕e3 ♘f3", is text: when
  // it got dropped, the game lost two moves and stopped there; for a pure coordinate line "a c e g", a little
  // extra margin below the board for letters without ascenders)
  return h.boards.areas.some(([x0, y0, x1, y1]) => {
    const bot = coord ? y1 + (y1 - y0) * 0.045 : y1;
    if (x < x0 || x > x1 || y < y0 || y > bot) return false;
    const mx = (x1 - x0) * 0.065;
    const my = (y1 - y0) * 0.065;
    const inner = x >= x0 + mx && x <= x1 - mx && y >= y0 + my && y <= y1 - my;
    // (a pawn move in the margin, on a line of moves, `moves`: "18.f4! e4 19.♘a3" right above the board. As a
    // coordinate it was dropped, and the game played 19.♘a3 without Black's reply)
    if (!inner && moves && isOcrMove(w.text)) return false;
    return inner || w.text.length <= 2 || /^(?:[a-h]+|[1-8]+)$/i.test(w.text);
  });
}

/** font sizes (pixels) of a page's text lines outside boards */
const textLines = (h: PpHeld) => h.ems.filter((e, i) => e > 0 && h.words[i].some((w) => !wordInBoard(h, w, isCoordLine(h.words[i]))));

/**
 * Typical font size of the book in PDF points, fallback for sparse pages in `ppSizes`: the median
 * size across dense pages (≥ MIN_BODY_LINES text lines), so a sparse page measures its
 * word boldness on the same scale as the others. The median of all lines (used here only when there are no dense pages)
 * can fall between two common text sizes: a few junk lines, e.g. pieces from an undetected
 * board, shifted it and changed which words looked bold on sparse pages.
 */
export function ppBodyPt(pages: PpHeld[]): number {
  const full: number[] = [];
  const pts: number[] = [];
  for (const h of pages) {
    const sy = h.ih > 0 ? h.fr.h / h.ih : 0;
    if (sy <= 0) continue;
    const real = textLines(h);
    for (const e of real) pts.push(e * sy);
    if (real.length >= MIN_BODY_LINES) full.push(ppSizes(h).body * sy);
  }
  const mid = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1];
  return full.length ? mid(full) : pts.length ? mid(pts) : 0;
}

/** Font size of each line on an image-reader page (pixels) and the page's typical size. */
export function ppSizes(h: PpHeld, fallbackPt = 0): { em: number[]; body: number } {
  // each line's size is estimated roughly (from its glyph heights): lines close to the page's typical size
  // page all get the same; on a sparse page (< 8 lines outside boards), fall back to the book size in
  // pt (`ppBodyPt`)
  const sizes = h.ems.filter((_, i) => h.words[i].length).sort((p, q) => p - q);
  const real = textLines(h);
  const sy = h.ih > 0 ? h.fr.h / h.ih : 0;
  const body =
    real.length >= MIN_BODY_LINES
      ? sizes[sizes.length >> 1]
      : fallbackPt > 0 && sy > 0
        ? fallbackPt / sy
        : real.length
          ? [...real].sort((p, q) => p - q)[real.length >> 1]
          : sizes.length
            ? sizes[sizes.length >> 1]
            : 0;
  // (line with few letters, e.g. "e4?!" or "3": its size is not measured reliably, so be looser; a standalone
  // number ≥ 1.15·body - e.g. a large exercise number next to a board - is not lowered to `body`)
  const few = (i: number) => h.words[i].reduce((n, w) => n + w.text.length, 0) <= 12;
  const soleNum = (i: number) => h.words[i].length === 1 && /^\d{1,3}$/.test(h.words[i][0].text.trim());
  const near = (e: number, i: number, b: number) => e >= (few(i) ? 0.55 : 0.78) * b && e <= (soleNum(i) ? 1.14 : 1.28) * b;
  // (also a line that measures larger only due to descenders below the baseline, parentheses, brackets,
  // g, p, y: without them it matches the page size. "1.♔f2?? h4! 2.♔f3 (2.♔g2 g4) 2...h3" measured 1.3x and
  // became a heading)
  // (on a dense page with a diagram, the "lines" read inside the board - coordinates, pieces - are often
  // more numerous than text lines, and the median falls on their size, above the text. A text line
  // with fewer tall letters then fell below the range, smaller, and its letters appeared thick for its
  // size: bold, like a main line. It also gets `body`, like the others, when it is close to the median of text
  // lines)
  const text = real.length >= MIN_BODY_LINES ? [...real].sort((p, q) => p - q)[real.length >> 1] : body;
  // (also a line that comes out larger only because of the piece symbols, taller than letters: "1.e4 c5 2.♘f3 d6 3.♗b5†
  // ♗d7 4.♗xd7† ♕xd7" came out 1.28 times the page's size, became a heading, and the whole game was lost)
  return {
    em: h.ems.map((e, i) => {
      const b = h.baseEms?.[i] ?? e;
      const f = h.figEms?.[i] ?? e;
      return near(e, i, body) || (b < e && near(b, i, body)) || (f < e && near(f, i, body)) || (text < body && e < body && near(e, i, text)) ? body : e;
    }),
    body,
  };
}

/**
 * Stroke width of regular (non-bold) book glyphs as a fraction of their size: the median across all words (regular
 * text is the majority). Typical values: regular 0.076-0.092, bold 0.121-0.156, "heavy" 0.188.
 * In a small sample (1-2 page snip or < 120 words) where bold dominates (median > 0.11), use a lower percentile
 * (15th, floored at 0.075) so bold stands out without turning everything bold in plain prose with heavy ink.
 */
export function ppWeight(pages: PpHeld[], bodyPt = ppBodyPt(pages)): number {
  const r: number[] = [];
  for (const h of pages) {
    const { em } = ppSizes(h, bodyPt);
    h.words.forEach((line, li) => {
      const coord = isCoordLine(line);
      for (const w of line) if (w.sw > 0 && w.text.length >= 3 && em[li] > 0 && !wordInBoard(h, w, coord)) r.push(w.sw / em[li]);
    });
  }
  r.sort((p, q) => p - q);
  if (!r.length) return 0;
  const med = r[r.length >> 1];
  if ((pages.length <= 2 || r.length < 120) && med > 0.11) return Math.max(0.075, r[Math.floor(r.length * 0.15)]);
  return med;
}

/**
 * Adaptive bimodal bold threshold (`rho = sw / em / weight`): finds the first clean/nearly empty valley between
 * regular body text (`rho ≈ 1.0`) and the first bold peak (`1.25-1.75`), with a safe fallback to `1.22` when the
 * sample is small, unimodal, or overlapping.
 */
export function ppBoldThreshold(pages: PpHeld[], weight: number, bodyPt = ppBodyPt(pages)): number {
  const DEF = 1.22;
  if (weight <= 0) return DEF;
  const STEP = 0.05;
  const LO = 0.7;
  const N = 26; // [0.70, 2.00)
  const bins = new Int32Array(N);
  let total = 0;
  for (const h of pages) {
    const { em } = ppSizes(h, bodyPt);
    h.words.forEach((line, li) => {
      if (em[li] <= 0) return;
      const coord = isCoordLine(line);
      for (const w of line) {
        if (w.sw <= 0 || w.text.length < 3 || wordInBoard(h, w, coord)) continue;
        const bi = Math.floor((w.sw / em[li] / weight - LO) / STEP);
        if (bi >= 0 && bi < N) (bins[bi]++, total++);
      }
    });
  }
  if (total < 250) return DEF;
  // find the first nearly empty valley v ∈ [1.15, 1.35) before the first true bold peak
  const minPeak = Math.max(12, Math.floor(total * 0.005));
  for (let v = 9; v <= 12; v++) {
    if (bins[v] > bins[v - 1]) continue;
    let vl = v;
    while (vl + 1 <= 13 && bins[vl + 1] <= bins[vl]) vl++;
    let peak = -1;
    let peakVal = 0;
    let above = 0;
    let passedPeak = false;
    for (let p = vl + 1; p < N; p++) {
      above += bins[p];
      if (!passedPeak && p <= 21) {
        if (bins[p] >= peakVal) (peakVal = bins[p]), (peak = p);
        else if (peakVal >= minPeak && bins[p] < peakVal * 0.7) passedPeak = true;
      }
    }
    if (
      peak > vl &&
      peakVal >= minPeak &&
      above >= total * 0.025 &&
      bins[vl] <= Math.max(4, Math.floor(total * 0.0025)) &&
      peakVal >= Math.max(bins[vl] * 8, 15)
    ) {
      const t = LO + (vl + 0.5) * STEP;
      return Math.max(1.2, Math.min(1.25, +t.toFixed(3)));
    }
  }
  return DEF;
}

/** regular / bold / heavy, from stroke width relative to the book's regular weight (0: unknown) */
const weightOf = (rho: number, thr = 1.22): 0 | 1 | 2 => (rho >= 1.8 ? 2 : rho >= thr ? 1 : 0);

/** tall characters/digits/piece symbols (when ≥ 3 in the line, its raw `em` is measured reliably) */
const TALL_CH_RE = /[0-9A-Zbdfhklt!?#\uE000-\uF8FF]/g;
/** 2-char pawn move square ("c5", "e4"): excluded from the general `digits` check for 2-letter prose words */
const PAWN_SQ_RE = /^[a-h][1-8]$/;
/** OCR move word (after stripping trailing annotation/punctuation marks, without sub-variation `)` / `;`) */
const OCR_BOLD_MOVE_RE = /^(?:\d{1,3}(?:\.{1,3}|…))?(?:[KQRBN\uE000-\uF8FF]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN\uE000-\uF8FF])?|[0O]-[0O](?:-[0O])?)$/;
const isOcrMove = (t: string): boolean => OCR_BOLD_MOVE_RE.test(t.trim().replace(/[+#†‡!?.,:±∓⩲⩱∞]+$/u, ''));
const isOcrMoveOrNum = (t: string): boolean => isOcrMove(t) || /^\d{1,3}(?:\.{1,3}|…)?$/.test(t.trim());

/**
 * OCR words converted into text chunks. Each word's "font" comes from the image: `ocr` (regular), `ocr-b` (bold),
 * `ocr-h` (heavy), plus `-s`/`-l` for lines clearly smaller or larger than the page's typical size. From these,
 * `fontRoles` detects the main line, just like in digital books. `weight`: the book's regular stroke weight (`ppWeight`).
 */
export function ppItems(h: PpHeld, weight: number, bodyPt = 0, boldThr = 1.22): Item[] {
  const sx = h.fr.w / h.iw;
  const sy = h.fr.h / h.ih;
  const { em, body } = ppSizes(h, bodyPt);
  const sureLo = Math.min(1.1, boldThr - 0.12);
  const sureHi = 1.36;
  const wOf = (r: number) => weightOf(r, boldThr);
  const items: Item[] = [];
  h.words.forEach((line, li) => {
    if (!line.length) return;
    // (the line height is its baseline. The median of word bottom edges, which remained without it,
    // dropped on lines with many parentheses and g, p, y: the gap from the previous line exceeded the
    // paragraph threshold, splitting "2.b5 g4+ 3.♔e2 …" from "He would also have lost after 1...g5?")
    const lb = h.bases?.[li];
    const bottoms = line.map((w) => w.y1).sort((p, q) => p - q);
    const base = lb !== undefined && Number.isFinite(lb) ? lb : bottoms[bottoms.length >> 1];
    // in books where the main line is printed in a smaller bold font, `ppSizes` snaps short
    // lines (≤ 12 chars) to `body`; for `rho` only (without changing `size`/`scale`), keep the raw `h.ems[li]`
    // when there are ≥ 3 tall chars, height is ≤ 0.785·body, and all words are already thicker than
    // regular text (`sw / body / weight ≥ 1.08`, so regular short lines like "8.0-0-0" stay `ocr`)
    const rawEm = h.ems[li];
    let rhoEm = em[li];
    if (body > 0 && weight > 0 && rawEm > 0 && rawEm < em[li] && rawEm <= 0.785 * body) {
      const tall = (line.map((w) => w.text).join('').match(TALL_CH_RE) ?? []).length;
      if (tall >= 3 && line.some((w) => w.sw > 0) && line.every((w) => w.sw <= 0 || w.sw / body / weight >= 1.08)) {
        rhoEm = rawEm;
      }
    }
    // stroke weight of each word relative to regular; when borderline (or unmeasured), follow neighboring words on the line
    const rho = line.map((w) => (weight > 0 && w.sw > 0 && rhoEm > 0 ? w.sw / rhoEm / weight : 0));
    const sure = (r: number) => r > 0 && (r < sureLo || r >= sureHi);
    // (move number: stroke width of 1-2 digits is poorly measured; regular "6" before bold "♘d4 d5" broke the
    // main line. Where neighboring words exist, it adopts their weight)
    // (same for any word up to two letters: "If", "It" at paragraph start read as bold; except a 2-letter pawn
    // move "c5" with a confident stroke width)
    const digits = line.map((w) => /^\d{1,3}\.?$/.test(w.text) || (w.text.length <= 2 && !PAWN_SQ_RE.test(w.text)));
    const regSw = line
      .filter((_, i) => rho[i] > 0 && rho[i] < sureLo)
      .map((w) => w.sw)
      .sort((a, b) => a - b);
    const lineRegSw = regSw.length ? regSw[regSw.length >> 1] : 0;
    // (a numbered move measured as regular, while without the number at its start it reaches bold, on a line with no
    // other certain word: bold, never heavy. In bold with thin horizontal strokes, 7 and 4 measure thinner
    // than letters, 5.5 against 6.9 for e; the main-line move "7...♘e7", alone on a line, took the
    // median of 7, e, 7 and came out regular. Only here: with the weight without the number for every word, regular moves
    // of another book came out heavy, and with the neighbours deciding, moves inside prose took the weight of
    // words that had been measured wrongly as bold)
    const sureCount = rho.filter((r) => sure(r)).length;
    const lifted = line.map((w, i) => {
      const moveSw = w.swMove ?? 0;
      return wOf(rho[i]) === 0 && sureCount === (sure(rho[i]) ? 1 : 0) && moveSw > 0 && weight > 0 && rhoEm > 0 && moveSw / rhoEm / weight >= boldThr;
    });
    const cls = rho.map((r, i) => {
      if (lifted[i]) return 1;
      if (sure(r) && !(digits[i] && line.length > 1)) return wOf(r);
      let left = -1;
      let right = -1;
      for (let k = i - 1; k >= 0 && left < 0; k--) if (sure(rho[k])) left = wOf(rho[k]);
      for (let k = i + 1; k < line.length && right < 0; k++) if (sure(rho[k])) right = wOf(rho[k]);
      if (left >= 0 && right >= 0) return left === right ? left : wOf(r);
      // line edge (only one confident neighbor, regular): a move with strong stroke width (e.g. "…prevent 5.d4!:") stays bold
      if ((left === 0 || right === 0) && r >= boldThr + 0.06 && isOcrMove(line[i].text) && (lineRegSw <= 0 || line[i].sw >= lineRegSw * 1.25)) return wOf(r);
      return left >= 0 ? left : right >= 0 ? right : wOf(r);
    });
    // pass 2: on a pure move line (≥ 3 words), a single move measured as regular between two bold moves stays bold
    if (line.length >= 3 && line.every((w) => isOcrMoveOrNum(w.text))) {
      const snap = [...cls];
      for (let i = 1; i < cls.length - 1; i++) {
        if (snap[i] === 0 && snap[i - 1] >= 1 && snap[i + 1] >= 1) cls[i] = Math.min(snap[i - 1], snap[i + 1]) as 0 | 1 | 2;
      }
    }
    // pass 3: on a prose line (≥ 4 words, ≥ 65% regular), isolated borderline purely alphabetic prose
    // words (e.g. "We could [B]include[p]") between regular words are smoothed to regular - never moves/symbols
    const nReg = cls.filter((c) => c === 0).length;
    if (line.length >= 4 && nReg >= Math.ceil(line.length * 0.65) && !line.every((w) => isOcrMoveOrNum(w.text))) {
      const snap = [...cls];
      for (let i = 0; i < cls.length; i++) {
        if (snap[i] !== 1) continue;
        const leftReg = i === 0 || snap[i - 1] === 0;
        const rightReg = i === cls.length - 1 || snap[i + 1] === 0;
        if (!leftReg || !rightReg) continue;
        if (/^[A-Za-z]{4,}[.,;:!?]?$/.test(line[i].text.trim()) && rho[i] < boldThr + 0.24) cls[i] = 0;
      }
    }
    const coord = isCoordLine(line);
    // a line with a numbered move ("18.♗f4!", "12...c5") outside every board: a line of moves, not a row of coordinates
    const moves = line.some((w) => /^\d{1,3}(?:\.|…|\.\.\.)\S/.test(w.text) && isOcrMove(w.text.replace(/^\d{1,3}(?:\.\.\.|…|\.)/, '')) && !wordInBoard(h, w, coord));
    const scale = body > 0 && em[li] < 0.7 * body ? '-s' : body > 0 && em[li] > 1.4 * body ? '-l' : '';
    // move line at heading weight, measured ≥ 1.15·body (within snap range, up to 1.28): a section
    // title with its moves ("a) 9...♗e7 - Early Deviations", "c) 6.e5 ♘d5 7.♘xb5 ♘b6 8.a4"), printed larger
    // than body text. At body size it did not become a heading and the section stayed inside the previous
    // game; keep its own (`size` only: weight was already measured against body). Not for lines without moves (player
    // names, "Example 8"), nor regular or merely bold weight
    const titled = body > 0 && rawEm > em[li] && rawEm >= 1.15 * body && cls.every((c) => c === 2) && line.some((w) => /^\d/.test(w.text.trim()) && isOcrMove(w.text));
    const size = (titled ? rawEm : em[li]) * sy;
    line.forEach((w, i) => {
      if (wordInBoard(h, w, coord, moves)) return;
      const x = h.fr.x0 + w.x0 * sx;
      items.push({ str: w.text, x, y: h.job.ph - (h.fr.y0 + base * sy), w: (w.x1 - w.x0) * sx, size, font: `ocr${['', '-b', '-h'][cls[i]]}${scale}` });
    });
  });
  return items;
}

/**
 * Boards on a page image: diagram "lines" (with squares in `cells`) and their bounding area.
 * `soft`: areas also include board-like regions that were not recognized (no diagram emitted): OCR otherwise
 * reads their pieces as "text" ("Q 8", "皇"), which can even become a heading and split games.
 */
function imageBoards(
  fr: Frame,
  pageH: number,
  cells: Cell[][],
  pageW = Infinity,
  target = 800,
  soft = false,
  crops?: Array<Gray | null>,
  skip?: Array<[number, number, number, number]>,
): { items: Item[]; areas: Array<[number, number, number, number]> } {
  // very small images (e.g. compressed scans): upscale so each square has enough pixels
  let img = fr.img;
  // (only when needed: upscaling a large image costs significant time with no benefit)
  const k = Math.min(3, Math.max(1, target / Math.max(img.w, img.h)));
  if (k > 1.3) img = resize(img, Math.round(img.w * k), Math.round(img.h * k));
  const sx = fr.w / img.w;
  const sy = fr.h / img.h;
  const items: Item[] = [];
  const areas: Array<[number, number, number, number]> = [];
  const weak: BoardBox[] = [];
  const inArea = (list: Array<[number, number, number, number]>, cx: number, cy: number) => list.some(([x0, y0, x1, y1]) => cx > x0 && cx < x1 && cy > y0 && cy < y1);
  for (const b of findBoards(img, Math.max(48, Math.min(img.w, img.h) * 0.08), soft ? weak : undefined)) {
    const x = fr.x0 + b.x * sx;
    const top = fr.y0 + b.y * sy;
    const side = b.side * sx;
    // outside the visible page (cropped): not a diagram of this page
    const high = (b.h ?? b.side) * sy;
    if (x + side / 2 < 0 || x + side / 2 > pageW || top + high / 2 < 0 || top + high / 2 > pageH) continue;
    // board already detected in this region (fallback pass): do not duplicate in cells/crops
    if (skip && inArea(skip, x + side / 2, top + high / 2)) continue;
    const id = cells.length;
    cells.push(boardCells(img, b));
    // (the crop for the diagram pack, with 10% padding as in its tests)
    if (crops) crops[id] = cropGray(img, b.x - b.side * 0.1, b.y - b.side * 0.1, b.x + b.side * 1.1, b.y + (b.h ?? b.side) + b.side * 0.1);
    // up to 0.6 square around: coordinates (a-h, 1-8), which are not page text
    areas.push([x - side * 0.075, top - side * 0.075, x + side * 1.075, top + high * 1.075]);
    const y = pageH - top;
    items.push({ str: '\u0001', x, y, w: side, size: side / 8, font: '#diagram', diagram: { placement: '8/8/8/8/8/8/8/8', turn: turnMark(img, b), label: null, caption: '', x, y, id } });
  }
  for (const b of weak) {
    const x = fr.x0 + b.x * sx;
    const top = fr.y0 + b.y * sy;
    const side = b.side * sx;
    const high = (b.h ?? b.side) * sy;
    if (!inArea(areas, x + side / 2, top + high / 2) && !(skip && inArea(skip, x + side / 2, top + high / 2))) {
      areas.push([x - side * 0.03, top - high * 0.03, x + side * 1.03, top + high * 1.03]);
    }
  }
  return { items, areas };
}

/**
 * Exercise numbers on image diagrams only in puzzle/exercise books: there they continue sequentially (19, 20, 21...,
 * in any order on each page). In a game book, anything looking like a number next to a diagram is a move number.
 */
export function dropStrayLabels(diagrams: BookDiagram[], scanned = false): void {
  const labelled = diagrams.filter((d) => d.label);
  if (!labelled.length) return;
  const nums = labelled.map((d) => Number(d.label));
  const sorted = [...nums].sort((a, b) => a - b);
  let next = 0;
  for (let i = 1; i < sorted.length; i++) if (sorted[i] - sorted[i - 1] === 1) next++;
  // consecutive numbers with (almost) no duplicates
  if (labelled.length >= 4 && next >= (labelled.length - 1) * 0.6 && new Set(nums).size >= labelled.length * 0.8) return;
  // image-based pages (`scanned`: all numbered diagrams are on these): exercise numbering restarts per chapter (so duplicates occur) and in two columns runs
  // "25, 28, 26, 29…"; it suffices that in book order each number is close to the previous one
  if (scanned && labelled.length >= 4 && labelled.every((d) => d.id !== undefined)) {
    let close = 0;
    for (let i = 1; i < nums.length; i++) if (Math.abs(nums[i] - nums[i - 1]) <= 4) close++;
    if (close >= (labelled.length - 1) * 0.6) return;
  }
  for (const d of labelled) d.label = null;
}

/** Text chunks of a page in visible page coordinates (horizontal text only). */
function textItems(lib: NonNullable<typeof pdfjs>, tc: { items: unknown[] } | null, view: Mat, pageH: number): Item[] {
  const items: Item[] = [];
  for (const it of (tc?.items ?? []) as Array<{ str: string; transform: number[]; width: number; fontName: string }>) {
    if (!it.str || !it.str.trim()) continue;
    const m = lib.Util.transform(view, it.transform) as Mat;
    // vertical or rotated text (e.g. on the spine): exclude
    if (Math.abs(m[1]) > Math.abs(m[0]) * 0.2 || m[0] <= 0) continue;
    const size = Math.hypot(m[2], m[3]) || Math.hypot(m[0], m[1]) || 10;
    const scale = Math.hypot(view[0], view[1]) || 1;
    items.push({ str: it.str, x: m[4], y: pageH - m[5], w: it.width * scale, size, font: it.fontName });
  }
  return items;
}

/** Load the PDF in pdf.js offline: character maps, standard fonts, and decoders from its local directory. */
function openDocument(lib: NonNullable<typeof pdfjs>, file: string) {
  const dir = pdfjsDir();
  const buf = fs.readFileSync(file);
  return lib.getDocument({
    // view over the same bytes, not a copy (a large PDF does not need double memory)
    data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
    // images come out as pixels (no canvas); JPX and JBIG2 use pdf.js wasm decoders
    isOffscreenCanvasSupported: false,
    // pdf.js requires a trailing "/" (not Windows backslashes)
    cMapUrl: `${toSlash(path.join(dir, 'cmaps'))}/`,
    cMapPacked: true,
    standardFontDataUrl: `${toSlash(path.join(dir, 'standard_fonts'))}/`,
    wasmUrl: `${toSlash(path.join(dir, 'wasm'))}/`,
  });
}

/**
 * Image diagrams on a text page: only diagram-sized images (not icons or rules), inside the visible page (e.g. not
 * the other half of a 2-up cropped PDF), and the same image drawn twice (e.g. with a mask) counts as one board.
 */
async function pictureBoards(imgs: Awaited<ReturnType<typeof pageImages>>, view: Mat, pw: number, ph: number, cells: Cell[][], crops?: Array<Gray | null>) {
  const out = { items: [] as Item[], areas: [] as Array<[number, number, number, number]> };
  for (const im of imgs) {
    const m = im.ctm;
    if (Math.min(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])) < 50) continue;
    const g = await im.get();
    if (!g || Math.min(g.w, g.h) < 64) continue;
    const fr = frameOf(g, m, view);
    if (fr.x0 > pw || fr.y0 > ph || fr.x0 + fr.w < 0 || fr.y0 + fr.h < 0) continue;
    const found = imageBoards(fr, ph, cells, pw, 800, true, crops);
    found.items.forEach((it, i) => {
      if (out.items.some((o) => Math.abs(o.x - it.x) < it.w / 4 && Math.abs(o.y - it.y) < it.w / 4)) return;
      out.items.push(it);
      out.areas.push(found.areas[i]);
    });
    // "weak" XObject boards also go into areas so they are masked out from OCR
    for (const a of found.areas.slice(found.items.length)) {
      const cx = (a[0] + a[2]) / 2;
      const cy = (a[1] + a[3]) / 2;
      if (!out.areas.some(([x0, y0, x1, y1]) => cx > x0 && cx < x1 && cy > y0 && cy < y1)) out.areas.push(a);
    }
  }
  return out;
}

/** All labeled diagrams are on pages read from image (OCR), even if the page's words were consumed by `annotateDiagrams`. */
export function labelsFromImage(lines: Line[], ocrPageSet?: ReadonlySet<number>): boolean {
  const fromImage = new Set<number>(ocrPageSet);
  for (const l of lines) if (l.segs.some((s) => s.font.startsWith('ocr'))) fromImage.add(l.page);
  const labelled = lines.filter((l) => l.diagram?.label);
  return labelled.length > 0 && labelled.every((l) => fromImage.has(l.page));
}

/**
 * Positions of image diagrams (`cells`, with the diagram pack when present) in the line diagrams, excluding
 * adjacent numbers that are not puzzle numbers.
 */
async function finishBoards(
  lines: Line[],
  cells: Cell[][],
  net: string | null,
  crops: Array<Gray | null> | undefined,
  signal?: AbortSignal,
  ocrPageSet?: ReadonlySet<number>,
): Promise<BookBoards | null> {
  if (!cells.length) return null;
  const boards = readBoards(cells);
  if (net && crops) {
    const read = await readDiagrams(net, cells.map((_, i) => crops[i] ?? null), signal);
    boards.fixed = new Map(read.flatMap((r, i) => (r ? [[i, r.placement] as [number, string]] : [])));
  }
  const pl = placements(boards);
  for (const l of lines) if (l.diagram?.id !== undefined) l.diagram.placement = pl[l.diagram.id];
  // (image pages: those that went through OCR or have OCR text)
  dropStrayLabels(
    lines.flatMap((l) => (l.diagram?.id !== undefined ? [l.diagram] : [])),
    labelsFromImage(lines, ocrPageSet),
  );
  return boards;
}

/** Reads all pages into lines. */
export async function readPdfLines(file: string, opts: ReadOptions = {}): Promise<{ title: string; author: string; pages: number; lines: Line[]; ocrPages: number; boards: BookBoards | null }> {
  const { signal, onPage, onOcr } = opts;
  const images = opts.images !== false;
  const lib = await loadPdfjs();
  const task = openDocument(lib, file);
  const byPage = new Map<number, Line[]>();
  const cells: Cell[][] = [];
  // with the diagram pack: the snip of each image board (same position as `cells`)
  const net = images ? (opts.diagramNet === undefined ? findDiagramNet() : opts.diagramNet) : null;
  const crops: Array<Gray | null> | undefined = net ? [] : undefined;
  // evaluation symbols as small inline images (±, ⩲…): probe on the first pages
  // with text, and if present, across the whole book (each page's command list is costly, ~7″ for 300 pages)
  let symbolPages: 'probe' | 'yes' | 'no' = 'probe';
  let probed = 0;
  let symbolsSeen = 0;
  // pages for OCR: from the pdf.js image (scanned page) or rendered via Windows
  // (page with garbled text: its image diagrams from pdf.js at native resolution, not from rendering)
  // (for scanned pages only the page number is kept: its ~25 MB image is re-read at OCR time; keeping
  // them all at once filled ~7 GB of memory for 300 pages and caused reading to crash)
  // (`scanned` 'auto': text page re-read from its image; from the large PDF image if it covers
  // the page, otherwise as rendered by Windows)
  const ocrJobs: OcrJob[] = [];
  const pack = images ? (opts.ppocr === undefined ? findPpocr() : opts.ppocr) : null;
  const geo = new Map<number, { view: Mat; pw: number; ph: number }>();
  let ocrPages = 0;
  const ocrPageSet = new Set<number>();
  try {
    const doc = await task.promise.catch((e: unknown) => {
      throw openError(e);
    });
    const meta = (await doc.getMetadata().catch(() => null))?.info as { Title?: string; Author?: string } | undefined;
    const [first, last] = opts.range ?? [1, doc.numPages];
    // pages with normal text that may contain image diagrams, plus puzzle-book cues in the text
    const later: number[] = [];
    let cues = 0;
    // pages with diagram coordinates in the text ("a b c d e f g h": scanned book with OCR text, where
    // the diagrams are inside the page image)
    const coords = new Set<number>();
    const scan: TextScan = { read: 0, ocr: 0, squares: 0, clean: 0 };
    for (let p = Math.max(1, first); p <= Math.min(doc.numPages, last); p++) {
      if (signal?.aborted) throw new Error('aborted');
      // a broken page does not stop the book: it is skipped and reading continues
      const page = await doc.getPage(p).catch(() => null);
      if (!page) continue;
      const vp = page.getViewport({ scale: 1 });
      const view = vp.transform as Mat;
      const tc = await page.getTextContent().catch(() => null);
      const items = textItems(lib, tc, view, vp.height);
      const { diagrams, rest } = findDiagrams(items);
      const quality = opts.asScan ? 'garbage' : textQuality(rest);
      const lines: Line[] = [];
      geo.set(p, { view, pw: vp.width, ph: vp.height });
      // images (pdf.js command list) only where needed: pages without normal text, or the second
      // pass below; otherwise a theory book would be unnecessarily slow
      let imgs: Array<{ ctm: Mat; get: () => Promise<Gray | null> }> = [];
      if (images && quality !== 'good' && !opts.asScan) imgs = await pageImages(lib, page).catch(() => []);
      // largest image: if it covers the page, the page is scanned
      const area = (m: Mat) => Math.abs(m[0] * m[3] - m[1] * m[2]);
      const big = imgs.length ? imgs.reduce((a, b) => (area(b.ctm) > area(a.ctm) ? b : a)) : null;
      const scanned = big !== null && area(big.ctm) > vp.width * vp.height * 0.5;
      if (images && quality !== 'good' && (scanned || quality === 'garbage')) {
        // OCR later, all together
        ocrJobs.push({ page: p, view, pw: vp.width, ph: vp.height, scanned, ...(scanned || opts.asScan ? {} : { boards: await pictureBoards(imgs, view, vp.width, vp.height, cells, crops) }) });
      } else {
        let syms: Item[] = [];
        if (symbolPages !== 'no' && quality === 'good' && rest.length) {
          syms = await symbolItems(lib, page, view, vp.height).catch(() => []);
          symbolsSeen += syms.length;
          if (symbolPages === 'probe' && (symbolsSeen >= 3 ? (symbolPages = 'yes') : ++probed >= 40)) symbolPages = symbolsSeen >= 3 ? 'yes' : 'no';
        }
        lines.push(...pageLines([...rest, ...diagrams, ...syms], p));
        // (page with chess-font diagrams: those are its diagrams, not images)
        if (images && !diagrams.length) later.push(p);
        if (/\ba ?b ?c ?d ?e ?f ?g ?h\b/.test(rest.map((it) => it.str).join(' ').replace(/\s+/g, ' '))) coords.add(p);
        for (const it of rest) if (CUE_RE.test(it.str)) cues++;
        const mt = moveTokens(rest.map((it) => it.str).join(' '));
        scan.squares += mt.squares;
        scan.clean += mt.clean;
      }
      page.cleanup();
      byPage.set(p, lines);
      scan.read++;
      scan.ocr = ocrJobs.length;
      opts.onText?.({ ...scan });
      onPage?.(p, doc.numPages);
    }
    // second pass: image diagrams on text pages in a puzzle book ("White to move"); in a
    // theory or game book, positions come from text moves, except on pages with coordinates in the text
    // (scanned book with OCR text: lines after a diagram start from its position)
    // book with text but broken moves (scanned with hidden OCR text, piece symbols without ToUnicode):
    // the image reader reads it all from page images; the PDF text remains as per-page fallback
    // (also books with text having no bold at all from scan conversion: text cannot distinguish the main
    // line, whereas the image reader detects it from stroke thickness)
    const boldless = () => scan.squares >= 300 && !Object.values(fontRoles([...byPage.values()].flat())).some((r) => r === 'main' || r === 'top');
    // (not when the PDF text is already good: ≥ 10 moves per page and 80% in the tree)
    const textGood = () => {
      const all = [...byPage.values()].flat();
      if (!all.length) return false;
      const st = parseBook(toParagraphs(all, fontRoles(all)).filter((q) => !q.diagram), { title: '', author: '' }).stats;
      const found = st.moves + st.unplaced;
      return found >= 10 * byPage.size && st.moves >= 0.8 * found;
    };
    if (pack && !opts.asScan && (textWarning(scan) === 'garbled' || boldless()) && !textGood()) {
      const queued = new Set(ocrJobs.map((j) => j.page));
      for (const [p, g] of geo) if (!queued.has(p)) ocrJobs.push({ page: p, ...g, scanned: 'auto' });
      ocrJobs.sort((a, b) => a.page - b.page);
      later.length = 0;
    }
    const second = opts.pictures || cues >= 3 ? later : later.filter((p) => coords.has(p));
    if (second.length) {
      for (const p of second) {
        if (signal?.aborted) throw new Error('aborted');
        const page = await doc.getPage(p).catch(() => null);
        if (!page) continue;
        const vp = page.getViewport({ scale: 1 });
        const view = vp.transform as Mat;
        const imgs = await pageImages(lib, page).catch(() => []);
        const boards = (await pictureBoards(imgs, view, vp.width, vp.height, cells, crops)).items;
        if (boards.length) {
          const tc = await page.getTextContent().catch(() => null);
          const { diagrams, rest } = findDiagrams(textItems(lib, tc, view, vp.height));
          const syms = symbolPages !== 'no' && rest.length ? await symbolItems(lib, page, view, vp.height).catch(() => []) : [];
          byPage.set(p, pageLines([...annotateDiagrams(boards, rest), ...diagrams, ...boards, ...syms], p));
        }
        page.cleanup();
      }
    }
    /** Image of a scanned page (the largest one from pdf.js), re-read from the PDF. */
    const scanFrame = async (p: number): Promise<Frame | null> => {
      const page = await doc.getPage(p).catch(() => null);
      if (!page) return null;
      try {
        const imgs = await pageImages(lib, page).catch(() => []);
        const area = (m: Mat) => Math.abs(m[0] * m[3] - m[1] * m[2]);
        const big = imgs.length ? imgs.reduce((a, b) => (area(b.ctm) > area(a.ctm) ? b : a)) : null;
        const g = big ? await big.get() : null;
        return g ? frameOf(g, big!.ctm, page.getViewport({ scale: 1 }).transform as Mat) : null;
      } finally {
        page.cleanup();
      }
    };
    // the image reader (if installed) reads all pages needing OCR; piece symbols
    // are decided at the end across the whole book. If it fails to start, Windows OCR below handles it.
    if (ocrJobs.length && pack) {
      const pp = new PpOcr(pack);
      const started = await pp.ready.then(
        () => true,
        () => false,
      );
      if (!started) pp.close();
      else {
        const win = ocrRuntimeAvailable() && ocrJobs.some((j) => j.scanned !== true) ? new SystemOcr(path.resolve(file)) : null;
        // (if Windows cannot open the PDF, pages it would render keep their text; same outside
        // Windows, where page rendering is unavailable: only pages with a full-page image are read)
        win?.ready.catch(() => {});
        // multiple pages in parallel across multiple reader processes: page imaging and glyph analysis
        // run single-threaded, so more model threads do not help (2-3 processes speed it up significantly)
        // ...as many as fit in free memory: ~1 GB each (measured 28/11: ~0.75 GB per process), with 1 GB headroom
        const cpus = os.cpus().length;
        const byMem = Math.floor(os.freemem() / 2 ** 30) - 1;
        const lanes = Math.max(1, Math.min(3, Number(process.env.KNIGHTBASE_PPOCR_LANES) || Math.min(cpus >= 12 ? 3 : cpus >= 8 ? 2 : 1, byMem)));
        const pps = [pp];
        for (let k = 1; k < lanes; k++) {
          const extra = new PpOcr(pack);
          if (await extra.ready.then(() => true, () => false)) pps.push(extra);
          else extra.close();
        }
        const abort = () => {
          for (const x of pps) x.close();
          win?.kill();
        };
        signal?.addEventListener('abort', abort);
        const root = path.join(os.tmpdir(), 'knightbase-book');
        fs.mkdirSync(root, { recursive: true });
        const tmp = fs.mkdtempSync(path.join(root, 'ocr-'));
        const held: PpHeld[] = [];
        const cands: Cand[] = [];
        // (Windows renders one page at a time)
        let winQueue: Promise<unknown> = Promise.resolve();
        const render = (page: number, width: number, bmp: string) => {
          const r = winQueue.then(() => win!.render(page, width, bmp, false));
          winQueue = r.catch(() => null);
          return r;
        };
        /** Image of a page and its OCR reading. */
        const readJob = async (job: OcrJob, reader: PpOcr): Promise<{ frame: Frame | null; res: Awaited<ReturnType<PpOcr['read']>> | null }> => {
            let frame: Frame | null = null;
            if (job.scanned !== false) {
              frame = await scanFrame(job.page);
              // (text page: only if its image covers the whole page, i.e., scanned with hidden text)
              if (frame && job.scanned === 'auto' && frame.w * frame.h < 0.5 * job.pw * job.ph) frame = null;
              // small image: upscale so letters have enough pixels for glyphs (up to ×3)
              const k = frame ? Math.min(3, (frame.w > frame.h ? 4000 : 2400) / Math.max(frame.img.w, 1)) : 1;
              if (frame && k > 1.15) frame = { ...frame, img: resize(frame.img, Math.round(frame.img.w * k), Math.round(frame.img.h * k)) };
            }
            if (!frame && win && job.scanned !== true) {
              // as rendered by Windows (2400 px on the short side of a standard page)
              const bmp = path.join(tmp, `p${job.page}.bmp`);
              const width = Math.min(4800, Math.max(2400, Math.round((job.pw / Math.max(1, Math.min(job.pw, job.ph))) * 2400)));
              const r = await render(job.page, width, bmp).catch(() => null);
              if (r && !r.error && fs.existsSync(bmp)) frame = { img: readBmp(fs.readFileSync(bmp)), x0: 0, y0: 0, w: job.pw, h: job.ph };
              fs.rmSync(bmp, { force: true });
            }
            const res = frame ? await reader.read(job.page, frame.img).catch(() => null) : null;
            return { frame, res };
        };
        // each process takes its pages in order; results are processed in page order
        const slots = ocrJobs.map(() => {
          let resolve!: (v: Awaited<ReturnType<typeof readJob>>) => void;
          const p = new Promise<Awaited<ReturnType<typeof readJob>>>((r) => (resolve = r));
          return { p, resolve };
        });
        const laneRuns = pps.map(async (reader, lane) => {
          for (let i = lane; i < ocrJobs.length; i += pps.length) {
            if (signal?.aborted) {
              slots[i].resolve({ frame: null, res: null });
              continue;
            }
            slots[i].resolve(await readJob(ocrJobs[i], reader).catch(() => ({ frame: null, res: null })));
          }
        });
        try {
          let done = 0;
          for (let i = 0; i < ocrJobs.length; i++) {
            const job = ocrJobs[i];
            const { frame, res } = await slots[i].p;
            if (signal?.aborted) throw new Error('aborted');
            if (frame && res) {
              let boards: { items: Item[]; areas: Array<[number, number, number, number]> };
              if (job.boards?.items.length) {
                // supplementary search on the rendered page only outside already detected boards
                const extra = imageBoards(frame, job.ph, cells, job.pw, 1400, true, crops, job.boards.areas);
                boards = extra.items.length || extra.areas.length
                  ? { items: [...job.boards.items, ...extra.items], areas: [...job.boards.areas, ...extra.areas] }
                  : job.boards;
              } else {
                boards = imageBoards(frame, job.ph, cells, job.pw, 1400, true, crops);
              }
              const h: PpHeld = { job, fr: { x0: frame.x0, y0: frame.y0, w: frame.w, h: frame.h }, iw: frame.img.w, ih: frame.img.h, ...(res.cells ? { cells: res.cells } : {}), boards, words: [], ems: [], baseEms: [], figEms: [], bases: [], pending: [] };
              const withCand = new Set(res.cands.map((c) => c.line));
              res.lines.forEach((l, li) => {
                h.ems.push(l.em);
                h.baseEms!.push(l.baseEm ?? l.em);
                h.figEms!.push(l.figEm ?? l.em);
                h.bases!.push(lineBase(l));
                // lines without candidate symbols become words immediately; the rest await the decision
                if (withCand.has(li)) {
                  h.words.push([]);
                  h.pending.push({ li, l });
                } else h.words.push(lineWords(l));
              });
              for (const c of res.cands) cands.push({ ...c, page: held.length });
              held.push(h);
            }
            onOcr?.(++done, ocrJobs.length);
          }
        } finally {
          signal?.removeEventListener('abort', abort);
          await Promise.all(laneRuns).catch(() => {});
          for (const x of pps) x.close();
          win?.close();
          fs.rmSync(tmp, { recursive: true, force: true });
        }
        // which candidates are piece symbols across the whole book
        const { cluster } = decideFigurines(cands);
        const figs = new Map<string, { figs: Map<number, string>; spans: Map<number, number> }>();
        cands.forEach((c, i) => {
          if (cluster[i] < 0) return;
          const key = `${c.page}:${c.line}`;
          const m = figs.get(key) ?? { figs: new Map<number, string>(), spans: new Map<number, number>() };
          m.figs.set(c.glyph, figChar(cluster[i]));
          if (c.span > 1) m.spans.set(c.glyph, c.span);
          figs.set(key, m);
        });
        held.forEach((h, hi) => {
          for (const { li, l } of h.pending) {
            const m = figs.get(`${hi}:${li}`);
            h.words[li] = lineWords(l, m?.figs, m?.spans);
          }
          h.pending = [];
        });
        const bodyPt = ppBodyPt(held);
        const weight = ppWeight(held, bodyPt);
        const boldThr = ppBoldThreshold(held, weight, bodyPt);
        const laid: Array<{ page: number; items: Item[]; cells?: LayoutCell[] }> = [];
        held.forEach((h) => {
          const words = ppItems(h, weight, bodyPt, boldThr);
          // (text page where the reader found nothing: keep the PDF text)
          if (!words.length && h.job.scanned === 'auto') return;
          const { diagrams: fontBoards, rest } = findDiagrams(words);
          const text = h.boards.items.length ? annotateDiagrams(h.boards.items, rest) : rest;
          laid.push({ page: h.job.page, items: [...text, ...fontBoards, ...h.boards.items], ...(h.cells?.length ? { cells: layoutCellsOnPage(h) } : {}) });
          if (words.length) {
            ocrPages++;
            ocrPageSet.add(h.job.page);
          }
        });
        // the book's column gap (separately for odd and even pages: scanning shifts them
        // differently; and at depth=1 for 4-column two-page spreads, separately on the left and right halves): on a page
        // where it is not detected on its own (a few column lines under full-width text), fall back to this
        const hints = bookColumnHints(laid);
        for (const p of laid) byPage.set(p.page, pageLines(p.items, p.page, 0, hints[p.page % 2] ?? undefined, p.cells));
        ocrJobs.length = 0;
      }
    }
    // (without the image reader, text pages keep their text)
    for (let i = ocrJobs.length - 1; i >= 0; i--) if (ocrJobs[i].scanned === 'auto') ocrJobs.splice(i, 1);
    // (when neither native OCR nor the image reader is available, these pages stay textless and
    // `import.ts` reports what is missing)
    if (ocrJobs.length && ocrRuntimeAvailable()) {
      // parallel OCR (up to 3 processes, depending on cores): each process runs on one core
      const workers = Math.max(1, Math.min(3, Math.floor(os.cpus().length / 2), Math.ceil(ocrJobs.length / 4)));
      // (with the PDF only when pages must be rendered: an unopenable PDF does not block scanned pages)
      const withPdf = ocrJobs.some((j) => !j.scanned);
      const pool = Array.from({ length: workers }, () => new SystemOcr(withPdf ? path.resolve(file) : null));
      const padded = process.platform === 'darwin';
      const nativeLayouts: Array<{ page: number; items: Item[] }> = [];
      // the reading model (if present): reads each scanned page in parallel with Windows OCR
      const vpack = opts.vlm === undefined ? findVlm() : opts.vlm;
      const vlm = vpack && ocrJobs.some((j) => j.scanned) ? new VlmOcr(vpack, path.join(vpack.dir, 'cache')) : null;
      const abort = () => {
        pool.forEach((o) => o.kill());
        vlm?.close();
      };
      signal?.addEventListener('abort', abort);
      // (inside knightbase-book: if the server shuts down mid-run, the next startup cleans it up via `removeStale`)
      const root = path.join(os.tmpdir(), 'knightbase-book');
      fs.mkdirSync(root, { recursive: true });
      const tmp = fs.mkdtempSync(path.join(root, 'ocr-'));
      try {
        await Promise.all(pool.map((o) => o.ready));
        let done = 0;
        let next = 0;
        const run = async (ocr: SystemOcr) => {
          while (next < ocrJobs.length) {
            const job = ocrJobs[next++];
            if (signal?.aborted) throw new Error('aborted');
            const bmp = path.join(tmp, `p${job.page}.bmp`);
            let frame = job.scanned ? await scanFrame(job.page) : null;
            // (scanned page with an unreadable image and no PDF on Windows: skipped)
            if (!frame && !withPdf) {
              onOcr?.(++done, ocrJobs.length);
              continue;
            }
            let res: OcrPage;
            let vtext: Promise<string> | null = null;
            let alt: { res: OcrPage; frame: Frame } | null = null;
            if (frame) {
              // scanned page: the PDF image, upscaled when letters are too small for OCR
              const native = frame.img;
              let img = native;
              const target = (frame.w > frame.h ? 3000 : 1800) / Math.max(img.w, 1);
              if (target > 1.25) img = resize(img, Math.round(img.w * Math.min(3, target)), Math.round(img.h * Math.min(3, target)));
              frame = { ...frame, img };
              // (to the model up to ~1.2 MP: that is what PaddleOCR-VL keeps, and transfer size is smaller)
              const f = Math.sqrt(1.2e6 / (native.w * native.h));
              vtext = vlm ? vlm.read(f < 1 ? resize(native, Math.round(native.w * f), Math.round(native.h * f)) : native, signal) : null;
              fs.writeFileSync(bmp, writeBmp(img));
              res = await ocr.ocr(job.page, bmp);
              // Windows OCR misses words (moves with piece symbols, even "f4", "0-0-0"), varying by resolution:
              // where moves are missing ("5 6", "8 9"), run a second pass at another resolution and merge words
              if (!res.error && missingMoves(res)) {
                const img2 = img === native ? resize(native, Math.round(native.w * 1.5), Math.round(native.h * 1.5)) : native;
                // (separate file: PowerShell may still hold a handle on the first one)
                const bmp2 = path.join(tmp, `p${job.page}b.bmp`);
                fs.writeFileSync(bmp2, writeBmp(img2));
                const res2 = await ocr.ocr(job.page, bmp2);
                fs.rmSync(bmp2, { force: true });
                if (!res2.error) alt = { res: res2, frame: { ...frame, img: img2 } };
              }
            } else {
              // garbled text: the page as rendered by Windows
              const width = Math.min(3400, Math.max(1700, Math.round((job.pw / Math.max(1, Math.min(job.pw, job.ph))) * 1700)));
              res = await ocr.render(job.page, width, bmp, true);
              frame = { img: fs.existsSync(bmp) ? readBmp(fs.readFileSync(bmp)) : { w: 1, h: 1, px: new Uint8Array(1) }, x0: 0, y0: 0, w: job.pw, h: job.ph };
            }
            fs.rmSync(bmp, { force: true });
            const { items: boards, areas } = res.error ? { items: [], areas: [] } : job.boards?.items.length ? job.boards : imageBoards(frame, job.ph, cells, job.pw, 1400, false, crops);
            const inBoard = (x: number, y: number) => areas.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
            let words = res.error ? [] : ocrItems(res, frame, job.ph, inBoard, padded);
            if (alt) words = mergeWords(words, ocrItems(alt.res, alt.frame, job.ph, inBoard, padded));
            // words missed by both: gaps containing ink are re-read individually
            if (!res.error && frame.img.w > 1) {
              const extra = await gapWords(ocr, job.page, frame.img, res.lines, path.join(tmp, `p${job.page}g`));
              if (extra.length) words = mergeWords(words, ocrItems({ ...res, lines: extra.map((w) => [w]) }, frame, job.ph, inBoard, padded));
            }
            if (vtext) words = retext(words, await vtext);
            const { diagrams: fontBoards, rest } = findDiagrams(words);
            const text = boards.length ? annotateDiagrams(boards, rest) : rest;
            const layout = [...text, ...fontBoards, ...boards];
            if (padded) nativeLayouts.push({ page: job.page, items: layout });
            byPage.set(job.page, pageLines(layout, job.page));
            if (words.length) {
              ocrPages++;
              ocrPageSet.add(job.page);
            }
            onOcr?.(++done, ocrJobs.length);
          }
        };
        await Promise.all(pool.map(run));
      } finally {
        signal?.removeEventListener('abort', abort);
        pool.forEach((o) => o.close());
        vlm?.close();
        fs.rmSync(tmp, { recursive: true, force: true });
      }
      // on macOS Vision OCR: reuse the book's column gap on sparse/illustrated pages as well
      if (nativeLayouts.length >= 3) {
        const hints = bookColumnHints(nativeLayouts);
        for (const p of nativeLayouts) byPage.set(p.page, pageLines(p.items, p.page, 0, hints[p.page % 2] ?? undefined));
      }
    }
    const lines = [...byPage.keys()].sort((a, b) => a - b).flatMap((p) => byPage.get(p)!);
    const boards = await finishBoards(lines, cells, net, crops, signal, ocrPageSet);
    return { title: meta?.Title?.trim() ?? '', author: meta?.Author?.trim() ?? '', pages: doc.numPages, lines, ocrPages, boards };
  } finally {
    await task.destroy();
  }
}

/**
 * Two-column page (scanned two-page spreads or two-column layout): the gap between them in the middle band
 * of the page where almost no lines cross (only full-width headings). Without this, lines from both
 * columns were merged.
 */
function gutterOf(items: Item[]): { left: number; right: number; loose?: boolean; band?: boolean } | null {
  const text = items.filter((it) => it.str.trim() && it.w > 0);
  if (text.length < 20) return null;
  const minX = Math.min(...text.map((it) => it.x));
  const width = Math.max(...text.map((it) => it.x + it.w)) - minX;
  if (width < 200) return null;
  // page lines (fragments at the same y-level; two columns share their lines when at the same height)
  const byY = [...text].sort((a, b) => b.y - a.y || a.x - b.x);
  const rowOf: number[] = [];
  let rows = 0;
  let rowY = Infinity;
  for (const it of byY) {
    if (Math.abs(rowY - it.y) > Math.max(2, 0.35 * it.size)) {
      rows++;
      rowY = it.y;
    }
    rowOf.push(rows - 1);
  }
  // how many lines cross each x: lines, not fragments, because a line split into many fragments (piece symbols
  // and moves separately, OCR words) was counted multiple times and blew past the threshold (the "gap" spanned the whole
  // OCR word page, or found "columns" on single-column pages with few lines)
  const bins = new Uint16Array(Math.ceil(width) + 1);
  const last = new Int32Array(bins.length).fill(-1);
  byY.forEach((it, i) => {
    for (let x = Math.max(0, Math.floor(it.x - minX)); x <= Math.min(bins.length - 1, Math.ceil(it.x + it.w - minX)); x++) {
      if (last[x] === rowOf[i]) continue;
      last[x] = rowOf[i];
      bins[x]++;
    }
  });
  // headings spanning the gutter (e.g. start of a game): up to 8% of lines; if not found, up to 15% (lines
  // from the left column extending slightly into a narrow gutter)
  // (and up to 30%: banded page with full-width text between two-column bands; only with the
  // strict checks at the end)
  let best: [number, number] | null = null;
  let loose = false;
  for (const share of [0.08, 0.15, 0.3]) {
    const limit = Math.max(2, Math.round(rows * share));
    for (let x = Math.floor(width * 0.3); x <= width * 0.7; x++) {
      if (bins[x] > limit) continue;
      let e = x;
      while (e + 1 < bins.length && bins[e + 1] <= limit) e++;
      if (!best || e - x > best[1] - best[0]) best = [x, e];
      x = e;
    }
    // (with the looser threshold, require the gap near mid-page: otherwise it detected "columns" on a page with a side diagram)
    if (best && best[1] - best[0] >= 6 && (share === 0.08 || Math.abs((best[0] + best[1]) / 2 - width / 2) <= width * 0.1)) {
      loose = share === 0.3;
      break;
    }
    best = null;
  }
  if (!best) return bandGutter(text, byY, rowOf, minX, width);
  const left = minX + best[0];
  const right = minX + best[1];
  const l = text.filter((it) => it.x + it.w <= right).length;
  const r = text.filter((it) => it.x >= right - 1).length;
  if (l < text.length * 0.25 || r < text.length * 0.25) return null;
  // few lines cross the entire gutter (in real columns, only headings do)
  const crossing = new Set(byY.flatMap((it, i) => (it.x < right - 1 && it.x + it.w > left + 1 ? [rowOf[i]] : []))).size;
  if (crossing * 2 > rows) return null;
  // the gutter is wider than a word space: in a single column with short lines (exercise solutions, a centered
  // diagram) the "gutter" might just be the space between two words on the few long lines
  const size = [...text.map((it) => it.size)].sort((a, b) => a - b)[text.length >> 1];
  const narrow = right - left < 0.75 * size;
  if (right - left < 0.5 * size) return null;
  // the right column has its own margin: its lines start at the same x, on the right edge of the gutter. In a single column
  // with many short move lines and a centered diagram, a "gutter" was detected, but the "right" fragments were
  // continuations of long lines, starting at arbitrary x positions
  const starts = new Map<number, number>();
  const rowStart = new Map<number, number>();
  byY.forEach((it, i) => {
    if (it.x >= left - 1) rowStart.set(rowOf[i], Math.min(rowStart.get(rowOf[i]) ?? Infinity, it.x));
  });
  for (const x of rowStart.values()) starts.set(Math.round(x / 4), (starts.get(Math.round(x / 4)) ?? 0) + 1);
  // (±1 bin of 4 units around the mode)
  let mode = 0;
  let aligned = 0;
  for (const k of starts.keys()) {
    const n = (starts.get(k - 1) ?? 0) + (starts.get(k) ?? 0) + (starts.get(k + 1) ?? 0);
    if (n > aligned) [mode, aligned] = [k, n];
  }
  // (including indented lines, e.g. moves: up to 48 units inside the margin)
  const near = [...rowStart.values()].filter((x) => x >= right - 4 && x <= right + 48).length;
  // narrow gutter (0.5-0.75x font size): only when most lines on the right side start
  // at the same x (a real column, not a word space)
  if ((narrow || loose) && !(rowStart.size >= 12 && aligned * 2 >= rowStart.size)) return null;
  // on scanned pages, when most lines in the right column are indented (e.g. moves/paragraphs
  // 10-32 units inside the margin, with >=80% of lines near the gutter), the mode lands on the indent instead of right
  const ocr = text.every((it) => it.font.startsWith('ocr'));
  const indented = ocr && rowStart.size >= 10 && near * 5 >= rowStart.size * 4 && mode * 4 >= right - 10 && mode * 4 <= right + 32;
  if (!((Math.abs(mode * 4 - right) <= 10 && near * 5 >= rowStart.size * 2) || indented)) return null;
  const grouped = new Map<number, Item[]>();
  byY.forEach((it, i) => grouped.set(rowOf[i], [...(grouped.get(rowOf[i]) ?? []), it]));
  if (isMoveTableGutter(grouped.values(), left, right)) return null;
  return { left, right, loose };
}

/**
 * Two-column move table ("1 d4   e6", "2 ♘f3   f5" in classic two-column chess books or Lichess/Chess.com snips):
 * left of the gap is move number + White move (1-3 short tokens) and right is a single Black move (1-2 short
 * tokens without a number). Not two book columns; if split, all White moves would be read before Black moves.
 * The number may be stuck to the move ("3.b1-c3", as PP-OCR reads it in tables in long algebraic).
 */
function isMoveTableGutter(rows: Iterable<Item[]>, left: number, right: number): boolean {
  let spanned = 0;
  let tableRows = 0;
  for (const row of rows) {
    if (row.some((it) => it.x < left - 1 && it.x + it.w > right + 1)) continue;
    const lItems = row.filter((it) => it.x + it.w <= right + 1).sort((a, b) => a.x - b.x);
    const rItems = row.filter((it) => it.x >= left - 1).sort((a, b) => a.x - b.x);
    if (!lItems.length || !rItems.length) continue;
    spanned++;
    const lText = lItems.map((it) => it.str.trim()).join(' ').trim();
    const rText = rItems.map((it) => it.str.trim()).join(' ').trim();
    const lToks = lText.split(/\s+/).filter(Boolean);
    const rToks = rText.split(/\s+/).filter(Boolean);
    if (
      lToks.length >= 1 &&
      lToks.length <= 3 &&
      rToks.length >= 1 &&
      rToks.length <= 2 &&
      // (also the number stuck to the move, as PP-OCR reads it: "3.b1-c3")
      /^\d{1,3}(?:\.?$|\.(?=\S))/.test(lToks[0]) &&
      !/^\d{1,3}\.?$/.test(rToks[0]) &&
      lText.length <= 16 &&
      rText.length <= 12
    ) {
      tableRows++;
    }
  }
  return spanned >= 4 && tableRows * 2 >= spanned;
}

/**
 * Image-based banded page (two columns, then full-width heading and intro, then two columns again): over
 * 30% of lines cross the center so coverage misses the gutter. However, column lines all share a gap wider than a
 * word space (≥ 0.7x font size) at the same x: their common overlap, if present in at least 6 lines, is the gutter
 * (`loose`, so full-width lines stay joined as `pageLines`). Without this, lines from both columns would merge.
 */
function bandGutter(text: Item[], byY: Item[], rowOf: number[], minX: number, width: number): { left: number; right: number; loose: boolean; band: boolean } | null {
  if (!text.every((it) => it.font.startsWith('ocr'))) return null;
  const size = [...text.map((it) => it.size)].sort((a, b) => a - b)[text.length >> 1];
  const rows = new Map<number, Item[]>();
  byY.forEach((it, i) => rows.set(rowOf[i], [...(rows.get(rowOf[i]) ?? []), it]));
  const gaps: Array<{ a: number; b: number; row: Item[] }> = [];
  for (const row of rows.values()) {
    const r = [...row].sort((a, b) => a.x - b.x);
    let best: [number, number] | null = null;
    for (let k = 1; k < r.length; k++) {
      const a = r[k - 1].x + r[k - 1].w;
      const b = r[k].x;
      const c = (a + b) / 2 - minX;
      if (b - a >= 0.7 * size && c >= width * 0.3 && c <= width * 0.7 && (!best || b - a > best[1] - best[0])) best = [a, b];
    }
    if (best) gaps.push({ a: best[0], b: best[1], row });
  }
  if (gaps.length < 6) return null;
  // the x coordinate contained in the most gaps, and their common overlap interval
  let at = 0;
  let most = 0;
  for (const { a, b } of gaps) {
    const x = (a + b) / 2;
    const n = gaps.filter((g) => g.a <= x && x <= g.b).length;
    if (n > most) [at, most] = [x, n];
  }
  if (most < 6 || most < rows.size * 0.2) return null;
  const share = gaps.filter((g) => g.a <= at && at <= g.b);
  const left = Math.max(...share.map((g) => g.a));
  const right = Math.min(...share.map((g) => g.b));
  if (right - left < 0.5 * size) return null;
  if (isMoveTableGutter(share.map((g) => g.row), left, right)) return null;
  const l = text.filter((it) => it.x + it.w <= right).length;
  const r = text.filter((it) => it.x >= right - 1).length;
  return l >= text.length * 0.25 && r >= text.length * 0.25 ? { left, right, loose: true, band: true } : null;
}

/**
 * Applies the book's column gutter (`hint`) to a page where none was found: valid when at least three lines have
 * text on both sides of it with nothing inside it (the rest are full-width text), or nothing in its trailing
 * font-size margin when their right-hand text starts at the right column's margin.
 */
function hintedGutter(items: Item[], hint: { left: number; right: number }): { left: number; right: number; loose: boolean } | null {
  const text = items.filter((it) => !it.diagram && it.str.trim() && it.w > 0);
  const left = hint.left + 1;
  const right = hint.right - 1;
  if (right - left < 2) return null;
  const rows: Item[][] = [];
  for (const it of [...text].sort((a, b) => b.y - a.y)) {
    const row = rows.find((r) => Math.abs(r[0].y - it.y) <= Math.max(2, 0.35 * Math.min(r[0].size, it.size)));
    if (row) row.push(it);
    else rows.push([it]);
  }
  // (the right column starts at the same x on every page, while the left is ragged-right and its long
  // lines enter the book gutter, "...The rook can go to c4 to" up to 287 with gutter 264-310: on a page where the
  // right column is mostly diagrams, fewer than three clean lines remained and column lines at the same
  // y merged. Exclude table cells on a single-column page, "22 points and above | Excellent" with gutter 222-257 and
  // Excellent at 280: there, the right-hand text does not start at the right column)
  const size = text.map((it) => it.size).sort((a, b) => a - b)[text.length >> 1] ?? 0;
  const near = Math.max(left, right - size);
  const apart = (row: Item[], l: number) => !row.some((it) => it.x < right && it.x + it.w > l) && row.some((it) => it.x + it.w <= l) && row.some((it) => it.x >= right);
  const atColumn = (row: Item[]) => Math.min(...row.filter((it) => it.x >= right).map((it) => it.x)) <= hint.right + size;
  let split = 0;
  for (const row of rows) if (apart(row, left) || (apart(row, near) && atColumn(row))) split++;
  if (split < 3 && text.length > 0 && text.every((it) => it.systemOcr === true)) {
    // with Apple Vision's padded bounding boxes, the gutter may be overlapped: require a repeating right margin
    const mid = (hint.left + hint.right) / 2;
    split = rows.filter((row) => {
      const r = row.filter((it) => it.x + it.w / 2 >= mid);
      if (!r.length || !row.some((it) => it.x + it.w < mid)) return false;
      const first = r.reduce((a, b) => (a.x < b.x ? a : b));
      return first.x >= mid - first.size * 0.4 && first.x <= mid + first.size * 1.5;
    }).length;
    if (split < 5) return null;
  }
  return split >= 3 ? { left: hint.left, right: hint.right, loose: true } : null;
}

export type GutterHint = { left: number; right: number; sub?: [GutterHint | null, GutterHint | null] };

/**
 * Computes the book's typical column gutter per page parity (`depth=0`), and, only for 4-column two-page spreads
 * where the left or right half has its own column gutter in enough spreads, separate `depth=1` hints on the
 * raw `x` coordinates of each half (before shifting the right page).
 */
export function bookColumnHints(laid: Array<{ page: number; items: Item[] }>): [GutterHint | null, GutterHint | null] {
  const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
  const found = laid.map((p) => ({ page: p.page, items: p.items, g: gutterOf(p.items) ?? narrowOcrGutter(p.items) }));
  const usual = (parity: number | null): GutterHint | null => {
    const gs = found.filter((f) => f.g && (parity === null || f.page % 2 === parity)).map((f) => f.g!);
    if (gs.length < Math.max(3, laid.length * (parity === null ? 0.3 : 0.15))) return null;
    return { left: med(gs.map((g) => g.left)), right: med(gs.map((g) => g.right)) };
  };
  const base: [GutterHint | null, GutterHint | null] = [usual(0) ?? usual(null), usual(1) ?? usual(null)];
  const subFound: Array<{ page: number; lg: GutterHint | null; rg: GutterHint | null }> = [];
  for (const f of found) {
    const g0 = f.g ?? (base[f.page % 2] ? hintedGutter(f.items, base[f.page % 2]!) : null);
    if (!g0) continue;
    const mid = (g0.left + g0.right) / 2;
    const rest = f.items.filter((it) => !(it.x < g0.left - 1 && it.x + it.w > g0.right + 1));
    const lg = gutterOf(rest.filter((it) => it.x + it.w / 2 < mid));
    const rg = gutterOf(rest.filter((it) => it.x + it.w / 2 >= mid));
    subFound.push({ page: f.page, lg: lg ? { left: lg.left, right: lg.right } : null, rg: rg ? { left: rg.left, right: rg.right } : null });
  }
  const spreads = subFound.length;
  const usualSub = (side: 'lg' | 'rg', parity: number | null): GutterHint | null => {
    if (!spreads) return null;
    const pool = parity === null ? subFound : subFound.filter((f) => f.page % 2 === parity);
    const gs = pool.map((f) => f[side]).filter((g): g is GutterHint => g !== null);
    if (gs.length < Math.max(3, pool.length * 0.15)) return null;
    return { left: med(gs.map((g) => g.left)), right: med(gs.map((g) => g.right)) };
  };
  const withSub = (parity: 0 | 1): GutterHint | null => {
    const b = base[parity];
    if (!b) return null;
    const sl = usualSub('lg', parity) ?? usualSub('lg', null);
    const sr = usualSub('rg', parity) ?? usualSub('rg', null);
    return sl || sr ? { ...b, sub: [sl, sr] } : b;
  };
  return [withSub(0), withSub(1)];
}

/**
 * Groups page items into lines (top to bottom, left to right). In multi-column layouts: full-width headings
 * split the page into bands, and within each band the left column comes first, then the right (with its x
 * shifted to the left column's margin so indents measure identically).
 */
/** Narrow column gutter in Apple Vision OCR (with word padding): requires a repeating right margin. */
function narrowOcrGutter(items: Item[]): { left: number; right: number; loose?: boolean } | null {
  const text = items.filter((it) => !it.diagram && it.str.trim());
  if (text.length < 80 || !text.every((it) => it.systemOcr === true)) return null;
  const sizes = text.map((it) => it.size).sort((a, b) => a - b);
  const size = sizes[sizes.length >> 1];
  const lo = Math.min(...text.map((it) => it.x));
  const hi = Math.max(...text.map((it) => it.x + it.w));
  if (hi - lo < size * 24) return null;
  const rows: Item[][] = [];
  for (const it of [...text].sort((a, b) => b.y - a.y)) {
    const row = rows.find((r) => Math.abs(r[0].y - it.y) < size * 0.4);
    if (row) row.push(it);
    else rows.push([it]);
  }
  let best: { x: number; count: number } | null = null;
  for (const item of text) {
    const x = item.x;
    if (x < lo + (hi - lo) * 0.4 || x > lo + (hi - lo) * 0.6) continue;
    let paired = 0;
    let aligned = 0;
    let margin = 0;
    let crossing = 0;
    for (const row of rows) {
      const l = row.filter((it) => it.x + it.w / 2 < x);
      const r = row.filter((it) => it.x + it.w / 2 >= x);
      if (row.some((it) => it.x < x - size * 0.5 && it.x + it.w > x + size * 0.5)) crossing++;
      if (!l.length || !r.length) continue;
      paired++;
      const start = Math.min(...r.map((it) => it.x));
      const end = Math.max(...l.map((it) => it.x + it.w));
      if (Math.abs(start - x) < size * 0.3) margin++;
      if (start >= x - size * 0.3 && start <= x + size * 1.5 && end <= x + size * 0.3 && end >= x - size * 3) aligned++;
    }
    if (margin >= 8 && aligned >= 12 && aligned >= paired * 0.55 && crossing <= rows.length * 0.15 && (!best || aligned > best.count)) best = { x, count: aligned };
  }
  return best ? { left: best.x - 1, right: best.x + 1 } : null;
}

/** A column cell of the page layout (`layout.ts`) in page coordinates: x to the right, y up (`top` > `bottom`). */
export type LayoutCell = { x0: number; x1: number; top: number; bottom: number };

/** The layout cells of a page read from its image, in page coordinates. */
function layoutCellsOnPage(h: PpHeld): LayoutCell[] {
  const sx = h.fr.w / h.iw;
  const sy = h.fr.h / h.ih;
  return (h.cells ?? []).map(([x0, y0, x1, y1]) => ({ x0: h.fr.x0 + x0 * sx, x1: h.fr.x0 + x1 * sx, top: h.job.ph - (h.fr.y0 + y0 * sy), bottom: h.job.ph - (h.fr.y0 + y1 * sy) }));
}

/**
 * The page's lines ordered by its layout cells (`layout.ts`): each item goes to the cell that holds its centre (or
 * the nearest one), and the cells come in reading order. Text above or below all cells (running heads, page numbers)
 * goes right before the first cell under it, or right after the last cell above it: on a scanned two-page spread the
 * right page's running head stays at the top of that page, not joined to the left one's. Cells of the same column
 * (the same left edge) share one left margin, moved to the page's, like the right column in `pageLines`.
 */
export function cellLines(items: Item[], page: number, cells: LayoutCell[]): Line[] {
  const groups: Item[][] = cells.map(() => []);
  const above: Item[][] = cells.map(() => []);
  const below: Item[][] = cells.map(() => []);
  const top = Math.max(...cells.map((c) => c.top));
  const bottom = Math.min(...cells.map((c) => c.bottom));
  const under = (it: Item) => (c: LayoutCell) => c.x0 < it.x + it.w && c.x1 > it.x;
  for (const it of items) {
    const cx = it.x + it.w / 2;
    const cy = it.y + (it.diagram ? 0.5 : 0.35) * it.size;
    if (cy > top) above[Math.max(0, cells.findIndex(under(it)))].push(it);
    else if (cy < bottom) {
      const i = cells.findLastIndex(under(it));
      below[i < 0 ? cells.length - 1 : i].push(it);
    } else {
      let best = 0;
      let bestD = Infinity;
      cells.forEach((c, i) => {
        const dx = Math.max(c.x0 - cx, 0, cx - c.x1);
        const dy = Math.max(c.bottom - cy, 0, cy - c.top);
        if (dx * dx + dy * dy < bestD) {
          bestD = dx * dx + dy * dy;
          best = i;
        }
      });
      groups[best].push(it);
    }
  }
  // (columns: cells whose left edges are within 1% of the page width of each other)
  const tol = 0.01 * (Math.max(...cells.map((c) => c.x1)) - Math.min(...cells.map((c) => c.x0)));
  const col = cells.map((c) => cells.findIndex((d) => Math.abs(d.x0 - c.x0) <= tol));
  const margin = new Map<number, number>();
  groups.forEach((g, i) => {
    for (const it of g) if (!it.diagram && it.str.trim()) margin.set(col[i], Math.min(margin.get(col[i]) ?? Infinity, it.x));
  });
  const base = Math.min(...margin.values());
  const out: Line[] = [];
  groups.forEach((g, i) => {
    const lines = [...groupLines(above[i], page), ...groupLines(g, page), ...groupLines(below[i], page)];
    const shift = (margin.get(col[i]) ?? base) - base;
    if (shift > 0 && Number.isFinite(shift)) for (const l of lines) l.x -= shift;
    out.push(...lines);
  });
  return out;
}

/**
 * `cells`: the page's layout cells (`layout.ts`), used when no column gutter is found (`gutterOf`, `narrowOcrGutter`,
 * the book's hint) and they hold two or more. Where a gutter is found, its own handling of full-width lines (running
 * heads, centred titles across both columns) stays: ordering by the cells instead cut those lines in two (A/B 13/12).
 */
export function pageLines(items: Item[], page: number, depth = 0, hint?: GutterHint, cells?: LayoutCell[]): Line[] {
  // (recursively, up to twice: scanned two-page spreads with two columns per page)
  const g = depth < 2 ? (gutterOf(items) ?? narrowOcrGutter(items) ?? (hint ? hintedGutter(items, hint) : null)) : null;
  if (!g) return depth === 0 && cells && cells.length > 1 ? cellLines(items, page, cells) : groupLines(items, page);
  const mid = (g.left + g.right) / 2;
  const nonDiag = items.filter((it) => !it.diagram);
  const ocrSizes = nonDiag.filter((it) => it.str.trim()).map((it) => it.size).sort((a, b) => a - b);
  const bodySize = ocrSizes[ocrSizes.length >> 1] ?? 10;
  const tightOcr = nonDiag.length > 0 && g.right - g.left < bodySize * 0.75 && nonDiag.every((it) => it.systemOcr === true);
  const pad = tightOcr ? bodySize * 0.6 : 1;
  const wide = items.filter((it) => it.x < g.left - pad && it.x + it.w > g.right + pad);
  // word crossing the column gutter: its entire line is full-width (page header split into words,
  // "GAME 2: A. | KHALIFMAN | - E. SVESHNIKOV 17": otherwise its fragments went to the start of each column)
  for (const s of [...wide]) {
    if (s.diagram) continue;
    for (const o of items) if (!o.diagram && !wide.includes(o) && Math.abs(o.y - s.y) <= Math.max(2, 0.35 * Math.min(o.size, s.size))) wide.push(o);
  }
  // full-width heading split into separate words (OCR: "Wijk aan | Zee 1999", game title above the
  // two columns): no word crosses the gutter, but both sides are only a word-space apart, and the line
  // is centered over the gutter without reaching the outer margins. (Two column text lines at the same
  // y reach edge to edge; in scanned books with a narrow column gutter, they used to merge.)
  const pageL = Math.min(...items.filter((o) => !o.diagram).map((o) => o.x));
  const pageR = Math.max(...items.filter((o) => !o.diagram).map((o) => o.x + o.w));
  for (const it of items) {
    if (it.diagram || wide.includes(it)) continue;
    const row = items.filter((o) => !o.diagram && Math.abs(o.y - it.y) <= Math.max(2, 0.35 * Math.min(o.size, it.size)));
    const left = row.filter((o) => o.x + o.w / 2 < mid);
    const right = row.filter((o) => o.x + o.w / 2 >= mid);
    if (!left.length || !right.length) continue;
    const gap = Math.min(...right.map((o) => o.x)) - Math.max(...left.map((o) => o.x + o.w));
    const x0 = Math.min(...row.map((o) => o.x));
    const x1 = Math.max(...row.map((o) => o.x + o.w));
    const centered = x0 > pageL + 2 * it.size && x1 < pageR - 2 * it.size && Math.abs((x0 + x1) / 2 - mid) < 3 * it.size;
    // (banded page: a full-width line only has a word space inside the column gutter)
    // (and not wider than a word space, 0.7x font size: when the column gutter is narrow, lines from both
    // columns must not merge)
    const full = !tightOcr && g.loose === true && gap < Math.min(0.8 * (g.right - g.left), 0.7 * it.size);
    // (also centered headings with wide letter spacing, "Game 1": their gap can be as wide as the column gutter)
    if (full || (centered && (!tightOcr || it.size > bodySize * 1.2 || x1 - x0 < (pageR - pageL) * 0.45) && (g.loose ? gap < 2 * it.size : gap < 0.6 * it.size && gap < g.right - g.left)))
      for (const o of row) if (!wide.includes(o)) wide.push(o);
  }
  // (banded page detected via common gap, `bandGutter`: large-font heading between bands
  // is full-width even if it only spans the left half; not on other pages with a loose gutter)
  if ('band' in g && g.band) {
    const sizes = items.filter((o) => !o.diagram && o.str.trim()).map((o) => o.size).sort((a, b) => a - b);
    const med = sizes[sizes.length >> 1] ?? 0;
    for (const it of items) if (!it.diagram && !wide.includes(it) && it.str.trim() && it.size >= 1.3 * med) for (const o of items) if (!o.diagram && !wide.includes(o) && Math.abs(o.y - it.y) <= Math.max(2, 0.35 * Math.min(o.size, it.size))) wide.push(o);
  }
  const rest = items.filter((it) => !wide.includes(it));
  // a word inside the column gap that does not reach the right column, one word space after a word of the left one on the same
  // line: the end of that line ("26.♖xg6 ♕xf3", with the column gap measured wide on a page with diagrams
  // on the left). With its centre right of the middle it went to the right column, and the move was lost from its line
  const tail = new Set<Item>();
  for (const it of [...rest].sort((p, q) => p.x - q.x)) {
    if (it.diagram || it.x + it.w / 2 < mid || it.x + it.w > g.right || !it.str.trim()) continue;
    const near = (o: Item) => !o.diagram && o !== it && Math.abs(o.y - it.y) <= Math.max(2, 0.35 * Math.min(o.size, it.size));
    if (rest.some((o) => near(o) && (o.x + o.w / 2 < mid || tail.has(o)) && o.x < it.x && it.x - (o.x + o.w) >= -1 && it.x - (o.x + o.w) < 0.7 * it.size)) tail.add(it);
  }
  const isLeft = (it: Item) => it.x + it.w / 2 < mid || tail.has(it);
  const leftX = Math.min(...rest.filter((it) => isLeft(it)).map((it) => it.x));
  const rightX = Math.min(...rest.filter((it) => !isLeft(it)).map((it) => it.x));
  const out: Line[] = [];
  let top = Infinity;
  for (const w of [...groupLines(wide, page), null]) {
    const bottom = w ? w.y : -Infinity;
    const band = rest.filter((it) => it.y <= top && it.y > bottom);
    out.push(...pageLines(band.filter((it) => isLeft(it)), page, depth + 1, depth === 0 ? (hint?.sub?.[0] ?? undefined) : undefined));
    const right = pageLines(band.filter((it) => !isLeft(it)), page, depth + 1, depth === 0 ? (hint?.sub?.[1] ?? undefined) : undefined);
    if (Number.isFinite(leftX) && Number.isFinite(rightX)) for (const l of right) l.x -= rightX - leftX;
    out.push(...right);
    if (w) out.push(w);
    top = bottom;
  }
  return out;
}

function groupLines(items: Item[], page: number): Line[] {
  const sorted = [...items].sort((p, q) => q.y - p.y || p.x - q.x);
  const out: Line[] = [];
  for (const it of sorted) {
    if (it.diagram) {
      out.push({ page, x: it.x, y: it.y, size: it.size, segs: [], diagram: it.diagram });
      continue;
    }
    const line = out.find((l) => !l.diagram && Math.abs(l.y - it.y) <= Math.max(2, 0.35 * Math.min(l.size, it.size)));
    const seg: Seg = { text: it.str, font: it.font, x: it.x, end: it.x + it.w };
    if (line) {
      line.segs.push(seg);
      line.size = Math.max(line.size, it.size);
    } else out.push({ page, x: it.x, y: it.y, size: it.size, segs: [seg] });
  }
  // superscripts ("2nd", "3rd": small characters slightly above baseline) stay on their line, not as a line of their own
  // (they used to split a heading in two: "...the development of the f1-" / "nd rd th" / "bishop (on the 2 , 3 or 4 move)")
  for (let i = out.length - 1; i >= 0; i--) {
    const s = out[i];
    if (s.diagram) continue;
    const x0 = Math.min(...s.segs.map((g) => g.x));
    const x1 = Math.max(...s.segs.map((g) => g.end));
    const host = out.find(
      (l) => l !== s && !l.diagram && s.size <= 0.7 * l.size && s.y > l.y && s.y - l.y <= 0.55 * l.size && l.segs.some((g) => g.x <= x1 + l.size && g.end >= x0 - l.size),
    );
    if (!host) continue;
    host.segs.push(...s.segs);
    out.splice(i, 1);
  }
  for (const l of out) {
    if (l.diagram) continue;
    l.segs.sort((p, q) => p.x - q.x);
    l.x = l.segs[0].x;
  }
  return out.sort((p, q) => q.y - p.y);
}

const GLYPH_SEG = /^\s*[iIlLtJD:.'’*r1�@%>W]{1,5}$/;

/**
 * OCR line containing only a move number and one move ("17 cxb3", "17 ... ♗f6", "20 e5!"): the main-line format in
 * books where each game move has its own line. Bold text normally separates it from commentary, which OCR misses.
 * Restricted to numbers without a trailing dot, matching those books: in books using "17.♘xe5", such a line is
 * just the end of a wrapped variation.
 */
// (line text is its fragments joined without spaces, "17cxb3": a single dot is excluded, ellipses are allowed)
const OCR_MOVE_LINE_RE = /^\d{1,3}\s*(?:(?:\.\s?){2,3}|…)?\s*(?:[^\s.]{0,5}?[a-h]?[1-8]?x?[a-h][1-8lIS](?:=?[QRBN])?|[O0]-[O0](?:-[O0])?)[+#†‡]?[!?]{0,2}$/u;

/** Image recognizer line with only a move number and one or two moves: "6 ♘d4 d5", "3 … c6", "12 … 0-0". */
const PP_MOVE = '(?:\\S{0,2}?[a-h]?[1-8]?x?[a-h][1-8](?:=?\\S)?|[O0]-[O0](?:-[O0])?)[+#†‡]?[!?]{0,2}';
const PP_MOVE_ROW_RE = new RegExp(`^\\d{1,3}\\.?\\s*(?:(?:\\.\\s?){2,3}|…)?\\s*${PP_MOVE}(?:\\s+${PP_MOVE})?$`, 'u');
/** a single move on its own */
const PP_MOVE_RE = new RegExp(`^${PP_MOVE}$`, 'u');

/**
 * Image recognizer line "number, short noise, move" ("17 s ♔g7", "12 ●1 ♘xd7") or "symbol, move"
 * ("* exd5"): the short token is Black's move ellipsis misread by the model as garbage.
 */
function fixDotRow(segs: Seg[], size = 0): void {
  if (segs.length < 2 || segs.length > 3 || !segs.every((s) => s.font.startsWith('ocr'))) return;
  const t = segs.map((s) => s.text.trim());
  const move = /^(?:\S{0,2}?[a-h]?[1-8]?x?[a-h][1-8]|[O0]-[O0])/;
  const last = t[t.length - 1];
  if (!move.test(last) || last.length > 9) return;
  // (up to four characters, "0香香": not a word, i.e. a single letter or something not purely alphabetic)
  const junk = t[1].length <= 4 && (t[1].length === 1 || /[^\p{L}]/u.test(t[1])) && !/[a-h][1-8]|^\d+$|^…$|[-]|^[O0]-[O0]/.test(t[1]);
  if (segs.length === 3 && /^\d{1,3}$/.test(t[0]) && junk) segs[1].text = '…';
  else if (segs.length === 2 && /^[^\p{L}\p{N}-…]{1,2}…?$/u.test(t[0])) segs[0].text = '…';
  // Black's move in the right table column when OCR completely dropped the "…" in the middle ("9          ♘e4")
  else if (segs.length === 2 && /^\d{1,3}\.?$/.test(t[0]) && size > 0 && segs[1].x - segs[0].end >= 10 * size) {
    segs[0].text = `${t[0].replace(/\.$/, '')} …`;
  }
}

/** figurine font symbols (same as `epub.ts`): Private Use Area or Latin-1 symbols (not letters, not "±") */
const FONT_FIG_RE = /[\p{Co}\xA1-\xAF\xB2-\xBF\xD7\xF7]/gu;
const FIGURINE_FONT_RE = /figurine/i;
/** accented Latin-1 letters: some legacy text fonts keep a figurine there ("2.g3 ëf6 3.ëc3" = ♘f6, ♘c3) */
const LETTER_FIG_RE = /[\xC0-\xD6\xD8-\xF6\xF8-\xFF]/g;
/** target square or capture immediately following a piece symbol ("f3", "xd5", "bd7", "1f3", "a5!") */
const AFTER_FIG_SQ_RE = /^[a-h]?[1-8]?[x×]?[a-h][1-8](?![a-z\d])/;
/** move at the end of the previous item (so "12.e4² d5" stays an evaluation symbol rather than a piece) */
const PREV_MOVE_END_RE = /(?:[a-h][1-8]|O-O(?:-O)?|0-0(?:-0)?)[+#†‡!?]*$/;
/** piece symbol: Unicode, from image classifier (U+E000-U+E0FF), or from figurine font (U+F100-U+F1FF) */
const BREAK_FIG = String.raw`[\u2654-\u265F\uE000-\uE0FF\uF100-\uF1FF]`;
/** last token of the line: optional move number and the start of a move ("R", "Kg", "Qx", "gxf", "a") */
const BREAK_WORD_RE = new RegExp(String.raw`^(\d{1,3}(?:\.{1,3}|…))?((${BREAK_FIG}|[KQRBN])?[a-h1-8]?[x×]?[a-h]?)$`);
const BREAK_PIECE_RE = new RegExp(String.raw`^(?:${BREAK_FIG}|[KQRBN])[a-h]?[1-8]?[x×]?[a-h][1-8](?![a-z\d])`);
const BREAK_PAWN_RE = /^[a-h](?:[x×][a-h])?[1-8](?![\d./a-z]|-\d)/;

/**
 * Move split across a line break (typesetting that breaks moves mid-token: "28.R" / "e4", "12.Kg" / "2",
 * "24.Qx" / "c6", "24.gxf" / "4", "28.Kc1 a" / "6-+"): the two lines join with no space. `a`: text so far,
 * `b`: next line. With a piece letter or pawn (also prose words: "plan B", "a") only with a move number or
 * after a move; with a piece symbol always. Returns where the split move starts in `a` (with its number), or -1.
 */
export function brokenMove(a: string, b: string): number {
  const words = a.slice(-48).split(/[\s([]+/);
  const w = words[words.length - 1];
  const m = BREAK_WORD_RE.exec(w);
  if (!m?.[2]) return -1;
  const [, num, body, piece] = m;
  if (!num && !(piece && !/[KQRBN]/.test(piece)) && !PREV_MOVE_END_RE.test(words[words.length - 2] ?? '')) return -1;
  return (piece ? BREAK_PIECE_RE : BREAK_PAWN_RE).test(body + b) ? a.length - w.length : -1;
}

function isMappableFig(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return !(code >= 0xe000 && code <= 0xe0ff) && !(code >= DIGITAL_FIG_BASE && code <= DIGITAL_FIG_BASE + 0xff);
}

function isCaptureSign(segs: Seg[], idx: number, offset: number): boolean {
  const before = segs[idx].text.slice(0, offset);
  if (before.trim()) return /[KQRBN♔-♟a-h1-8\uF100-\uF1FF]$/.test(before.trimEnd());
  for (let k = idx - 1; k >= 0; k--) {
    if (segs[k].text.trim()) return /[KQRBN♔-♟a-h1-8\uF100-\uF1FF]$/.test(segs[k].text.trimEnd());
  }
  return false;
}

function isFigPos(segs: Seg[], idx: number, size: number, ch: string, offset: number): boolean {
  const s = segs[idx];
  if (ch === '×' && isCaptureSign(segs, idx, offset)) return false;
  if (ch === '·' && /^[\s•·.…]+$/.test(s.text)) return false;
  const before = s.text.slice(0, offset);
  const after = s.text.slice(offset + ch.length);
  let pi = idx - 1;
  while (pi >= 0 && !segs[pi].text.trim()) pi--;
  const prev = pi >= 0 ? segs[pi] : undefined;
  let ni = idx + 1;
  while (ni < segs.length && !segs[ni].text.trim()) ni++;
  const next = ni < segs.length ? segs[ni] : undefined;
  // promotion ("e8=£")
  if (/[a-h][18]=\s?$/.test(before)) return true;
  if (!before.trim() && prev && s.x - prev.end < 0.5 * size && /[a-h][18]=$/.test(prev.text.trimEnd())) return true;
  // in the same segment: symbol + optional space + square ("©a5", "© f3")
  if (after.trim()) {
    if (/^[ \t]?[a-h]?[1-8]?[x×]?[a-h][1-8](?![a-z\d])/.test(after)) {
      if (/^[ \t]/.test(after) && PREV_MOVE_END_RE.test(before.trimEnd())) return false;
      return true;
    }
    return false;
  }
  // in the next segment: square close to the right ("©" + "a5", "©" + "f3")
  if (next && next.x - s.end < 0.8 * size && AFTER_FIG_SQ_RE.test(next.text.trimStart())) {
    // "12.e4² d5": evaluation symbol attached to the previous move, not a piece for the next one
    if (!before.trim() && prev && PREV_MOVE_END_RE.test(prev.text.trimEnd()) && s.x - prev.end <= 0.18 * size && next.x - s.end > 0.18 * size) {
      return false;
    }
    return true;
  }
  return false;
}

/** Line text: space only where pieces are separated (the piece letter sticks to the square). */
function joinSegs(
  segs: Seg[],
  size: number,
  role: (font: string, text: string) => FontRole,
  ocrBoldMain = false,
  figChars?: ReadonlySet<string>,
  mapFig?: (font: string, ch: string) => string,
): Run[] {
  const runs: Run[] = [];
  let prevEnd = -Infinity;
  let prevFig = false;
  // image-based page: when `ocr-b` is the main line and `ocr-h` fell into `prose` (e.g. because
  // they share the same weight as "Game N" headings), a very bold move (`rho ≥ 1,8`) or piece next to
  // `ocr-b` on a line containing `ocr-b` stays main line (never a standalone `ocr-h` line like a heading or
  // chapter index, no effect when `ocr-h` is `top`)
  const hasOcrBold = ocrBoldMain && segs.some((q) => q.font === 'ocr-b');
  const effRole = (idx: number): FontRole => {
    const q = segs[idx];
    const qr = role(q.font, q.text);
    if (qr === 'prose' && q.font === 'ocr-h' && hasOcrBold && (isOcrMove(q.text) || segs[idx - 1]?.font === 'ocr-b' || segs[idx + 1]?.font === 'ocr-b')) return 'main';
    return qr;
  };
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    // evaluation symbol from image ("11.cxd4±"): belongs directly to the preceding move, with its role
    if (s.font === SYMBOL_FONT && runs.length && s.x - prevEnd < 0.8 * size) {
      runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/\s+$/, '') + s.text;
      prevEnd = s.end;
      prevFig = false;
      continue;
    }
    let r = effRole(i);
    // piece symbol rendered as garbage in a different font from the square ("'ii'" + "e2"): belongs to the
    // immediately following move
    const nextSeg = segs[i + 1];
    if (r !== 'piece' && nextSeg && GLYPH_SEG.test(s.text) && /[iIlLtJDrW�:*@%>]/.test(s.text) && /^x?[a-h]/.test(nextSeg.text) && nextSeg.x - s.end < 0.3 * size) {
      r = role(nextSeg.font, nextSeg.text);
    }
    // the piece letter/symbol takes the role of the next (or previous) piece on the line
    if (r === 'piece') {
      const next = segs.slice(i + 1).find((q) => role(q.font, q.text) !== 'piece');
      const prev = [...segs.slice(0, i)].reverse().find((q) => role(q.font, q.text) !== 'piece');
      r = next ? role(next.font, next.text) : prev ? role(prev.font, prev.text) : 'prose';
    }
    // move number before a main-line move on an image-based page ("6" separate from "♘d4 d5", or "3" +
    // "..." + "f5"): a single digit's stroke weight is hard to measure, and without this the main line broke there
    if (r === 'prose' && s.font.startsWith('ocr') && /^\d{1,3}\.?$/.test(s.text.trim())) {
      const afterIdx = segs.findIndex((q, k) => k > i && !/^[\s•·.…]+$/.test(q.text));
      const ar = afterIdx >= 0 ? effRole(afterIdx) : 'prose';
      if (ar === 'main' || ar === 'top') r = ar;
    }
    // "• • •" of the main line in another font (OCR books: "8• • •c6"): stays with the move
    if (r !== 'main' && r !== 'top' && /^[\s•·.…]+$/.test(s.text) && runs[runs.length - 1]?.main) r = runs[runs.length - 1].top ? 'top' : 'main';
    let rawText = s.text;
    // legacy figurine font with Latin-1 / PUA symbols ("©", "®", "£", PUA): map to `DIGITAL_FIG_BASE`
    // per `(font, char)` across the document, without touching normal prose (e.g. "© 2024")
    if (mapFig && figChars?.size && s.font !== SYMBOL_FONT && !s.font.startsWith('ocr')) {
      rawText = rawText
        .replace(FONT_FIG_RE, (ch, offset: number) => {
          if (!isMappableFig(ch) || !figChars.has(`${s.font}\0${ch}`)) return ch;
          if (ch === '×' && isCaptureSign(segs, i, offset)) return ch;
          return mapFig(s.font, ch);
        })
        .replace(LETTER_FIG_RE, (ch) => (figChars.has(`${s.font}\0${ch}`) ? mapFig(s.font, ch) : ch))
        .replace(/([\uF100-\uF1FF])[ \t]+(?=[a-h]?[1-8]?[x×]?[a-h][1-8](?![a-z\d]))/g, '$1');
    }
    const gap = s.x - prevEnd;
    // words from the image reader with exactly the same box: all the letters of the line became one piece of ink (e.g.
    // a game header in white letters on a black bar, "V.Babula – M.Kaminski"), and the gap between them cannot be
    // measured. The reader's space between them stays; without it, it became "V.Babula-M.Kaminski", which was no longer
    // read as a players line
    const sameBox = i > 0 && s.font.startsWith('ocr') && segs[i - 1].font.startsWith('ocr') && s.x === segs[i - 1].x && s.end === segs[i - 1].end;
    // check/symbol attached after a move in another font ("¦e1" + "†"): stays with the move
    const tail = runs.length && gap < 0.3 * size ? /^[†‡+#!?]+/.exec(rawText) : null;
    if (tail) runs[runs.length - 1].text += tail[0];
    const segText = tail ? rawText.slice(tail[0].length) : rawText;
    const trimmedStart = segText.trimStart();
    // figurine symbol attached to the following square ("8 ... © a5" → "8 ... \uF100a5", "2 © f3" → "2 \uF100f3")
    const glueFig = prevFig && runs.length > 0 && gap < 0.8 * size && AFTER_FIG_SQ_RE.test(trimmedStart);
    const gluePromo =
      !glueFig &&
      runs.length > 0 &&
      gap < 0.5 * size &&
      /[a-h][18]=$/.test(runs[runs.length - 1].text.trimEnd()) &&
      /^[\uF100-\uF1FF]/.test(trimmedStart);
    if (glueFig) {
      while (runs.length > 1 && !runs[runs.length - 1].text.trim()) runs.pop();
      runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/([\uF100-\uF1FF])[ \t]+$/, '$1');
    } else if (gluePromo) {
      runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/[ \t]+$/, '');
    }
    const body = glueFig || gluePromo ? trimmedStart : segText;
    const space = !glueFig && !gluePromo && runs.length > 0 && (gap > 0.18 * size || sameBox) && !/\s$/.test(runs[runs.length - 1].text) && !/^\s/.test(body);
    const main = r === 'main' || r === 'top';
    const top = r === 'top';
    const text = (space ? ' ' : '') + body;
    const last = runs[runs.length - 1];
    if (!text) {
      prevEnd = s.end;
      if (tail) prevFig = false;
      continue;
    }
    if (last && last.main === main && Boolean(last.top) === top) last.text += text;
    else runs.push(top ? { text, main, top } : { text, main });
    if (body.trim()) prevFig = /[\uF100-\uF1FF][ \t]*$/.test(body);
    prevEnd = s.end;
  }
  return runs;
}

/**
 * Font roles inferred from usage: the most frequent is prose; fonts with almost only one letter or symbol
 * per span are figurines; fonts writing mostly moves are the main line; fonts appearing mostly on
 * "Position after"/"Diagram" lines are captions.
 */
export function fontRoles(lines: Line[]): Record<string, FontRole> {
  const st = new Map<string, { chars: number; items: number; single: number; tokens: number; moves: number; caption: number; numbers: number }>();
  for (const l of lines) {
    const lineText = l.segs.map((s) => s.text).join('');
    const isCaption = /^\s*(position after|(analysis )?diagram|θέση μετά|stellung nach|диаграмма)/i.test(lineText);
    for (const s of l.segs) {
      let f = st.get(s.font);
      if (!f) st.set(s.font, (f = { chars: 0, items: 0, single: 0, tokens: 0, moves: 0, caption: 0, numbers: 0 }));
      f.chars += s.text.length;
      f.items++;
      if (s.text.trim().length <= 2 && !/^\d+\.?$/.test(s.text.trim())) f.single++;
      if (/^\s*\d+\s*$/.test(s.text)) f.numbers++;
      if (isCaption) f.caption++;
      for (const t of s.text.split(/\s+/).filter(Boolean)) {
        f.tokens++;
        if (MOVE_RE.test(t.replace(/[.,;:)\]]+$/, '')) || OCR_MOVE_RE.test(t.replace(/[.,;:)\]]+$/, '')) || /^\d{1,3}\.(\.\.)?$/.test(t)) f.moves++;
      }
    }
  }
  // (in an image snip with more bold text than prose, prose remains regular `ocr`, not `ocr-b`/`ocr-h`)
  const prose = [...st.entries()].sort((a, b) => Number(/^ocr-[bh]/.test(a[0])) - Number(/^ocr-[bh]/.test(b[0])) || b[1].chars - a[1].chars)[0]?.[0];
  const roles: Record<string, FontRole> = {};
  for (const [font, f] of st) {
    if (font === prose) roles[font] = 'prose';
    else if (f.single / f.items >= 0.8) roles[font] = 'piece';
    else if (f.caption / f.items >= 0.6) roles[font] = 'caption';
    else if (f.numbers / f.items >= 0.8) roles[font] = 'other';
    else if (f.tokens && f.moves / f.tokens >= 0.35) roles[font] = 'main';
    else roles[font] = 'prose';
  }
  topLevelFont(lines, roles);
  return roles;
}

/**
 * Two main-line levels: the chapter line in its own font on move-only lines ("1.e4 e5 2.♘f3 ♘c6 3.♗c4",
 * "3…g6", "4.d4"), and section main lines ("E5) 5…♘a5! 6.♗e2") inline with prose. The former becomes 'top':
 * its moves continue the chapter line, not the last section. Only when the two separate clearly
 * (standalone on line ≥ 60% / ≤ 35%).
 */
function topLevelFont(lines: Line[], roles: Record<string, FontRole>): void {
  const mains = Object.keys(roles).filter((f) => roles[f] === 'main');
  if (mains.length < 2) return;
  const st = new Map<string, { lines: number; alone: number }>();
  for (const l of lines) {
    const segs = l.segs.filter((s) => s.text.trim() && roles[s.font] !== 'piece');
    const fonts = new Set(segs.map((s) => s.font));
    for (const f of fonts) {
      if (roles[f] !== 'main') continue;
      // only lines containing a move in this font (excluding chapter titles and captions)
      const text = segs.filter((s) => s.font === f).map((s) => s.text).join(' ');
      if (!text.split(/\s+/).some((t) => MOVE_RE.test(t.replace(/[.,;:)\]!?]+$/, '')) || /^\d{1,3}\.(\.\.)?\S/.test(t))) continue;
      const a = st.get(f) ?? { lines: 0, alone: 0 };
      a.lines++;
      if (fonts.size === 1) a.alone++;
      st.set(f, a);
    }
  }
  const ratio = (f: string) => {
    const a = st.get(f);
    return a && a.lines ? a.alone / a.lines : 0;
  };
  const ranked = mains.filter((f) => (st.get(f)?.lines ?? 0) >= 10).sort((a, b) => ratio(b) - ratio(a));
  if (ranked.length < 2) return;
  const [top, next] = ranked;
  if (ratio(top) >= 0.6 && ratio(next) <= 0.35 && (st.get(top)?.alone ?? 0) >= 20) roles[top] = 'top';
}

/**
 * Group lines into paragraphs: start a new paragraph on large vertical gaps, indentation changes, headings,
 * and captions; strip page numbers and repeating headers.
 */
/**
 * Text line spacing on image-based pages: mode of the distance between consecutive lines on the same page
 * (in 2% bins of `base`, combined with both adjacent bins), taking the median within 4%. Returns 0 when
 * fewer than 40 distances exist.
 */
export function scanPitch(lines: Line[], base: number): number {
  const scanned = (l: Line) => !l.diagram && l.segs.length > 0 && l.segs.every((s) => s.font.startsWith('ocr'));
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1];
    const b = lines[i];
    if (a.page !== b.page || !scanned(a) || !scanned(b)) continue;
    const g = a.y - b.y;
    if (g >= 0.9 * base && g <= 2.5 * base) gaps.push(g);
  }
  if (gaps.length < 40) return 0;
  const bin = 0.02 * base;
  const count = new Map<number, number>();
  for (const g of gaps) count.set(Math.round(g / bin), (count.get(Math.round(g / bin)) ?? 0) + 1);
  let best = 0;
  let most = -1;
  for (const k of count.keys()) {
    const n = (count.get(k - 1) ?? 0) + count.get(k)! + (count.get(k + 1) ?? 0);
    if (n > most || (n === most && k < best)) {
      most = n;
      best = k;
    }
  }
  const near = gaps.filter((g) => Math.abs(g - best * bin) <= 0.04 * best * bin).sort((p, q) => p - q);
  return near[near.length >> 1];
}

export function toParagraphs(lines: Line[], roles: Record<string, FontRole>): Paragraph[] {
  if (!lines.length) return [];
  const all = lines;
  lines = lines.filter((l) => !l.diagram);
  if (!lines.length) return [];
  // base font size and left margin: the most frequent values
  const mode = (xs: number[]) => {
    const c = new Map<number, number>();
    for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1])[0][0];
  };
  const base = mode(lines.map((l) => Math.round(l.size)));
  const left = mode(lines.map((l) => Math.round(l.x)));
  // right margin: the most frequent line end (full-width lines)
  const endOf = (l: Line) => l.segs[l.segs.length - 1].end;
  const right = mode(lines.map((l) => Math.round(endOf(l))));
  const centered = (l: Line) => !l.diagram && l.x - left > 3 * base && Math.abs(l.x - left - (right - endOf(l))) < 1.5 * base;
  // headers/footers repeated across many pages
  const pages = new Set(lines.map((l) => l.page)).size;
  const textOf = (l: Line) => l.segs.map((s) => s.text).join('').trim();
  // only the top and bottom line of each page: otherwise single-move lines ("5 ... d6" → "# ... d#")
  // look identical and were dropped as headers (books with one move per line)
  const top = new Map<number, number>();
  const bottom = new Map<number, number>();
  for (const l of lines) {
    top.set(l.page, Math.max(top.get(l.page) ?? -Infinity, l.y));
    bottom.set(l.page, Math.min(bottom.get(l.page) ?? Infinity, l.y));
  }
  const edge = (l: Line) => l.y >= top.get(l.page)! - 1 || l.y <= bottom.get(l.page)! + 1;
  const repeated = new Map<string, number>();
  for (const l of lines) if (edge(l)) repeated.set(textOf(l).replace(/\d+/g, '#'), (repeated.get(textOf(l).replace(/\d+/g, '#')) ?? 0) + 1);
  // header with page number, even on a few pages ("Solutions to Advanced Exercises 351", "348 Chapter
  // Title" on even pages): the number always keeps a constant offset from the PDF page
  const folio = (l: Line) => {
    const t = textOf(l);
    const m = /^(\d{1,4})(?=\D)|(?<=\D)(\d{1,4})$/.exec(t);
    const key = t.replace(/\d+/g, '#');
    return m && t.length < 80 && /\p{L}{3}/u.test(key) ? `${key}|${Number(m[1] ?? m[2]) - l.page}` : null;
  };
  const folios = new Map<string, number>();
  for (const l of lines) {
    const k = edge(l) ? folio(l) : null;
    if (k) folios.set(k, (folios.get(k) ?? 0) + 1);
  }
  // header with changing text (game or chapter name: "GAME 2: A. KHALIFMAN - E. SVESHNIKOV 17"): its number
  // keeps the same offset from the PDF page as the rest of the book (same offset on at least 30% of pages)
  const folioOff = (l: Line): number | null => {
    const t = textOf(l);
    const m = /^(\d{1,4})(?=\D)|(?<=\D)(\d{1,4})$/.exec(t);
    return m && t.length < 80 && (t.match(/\p{L}{3,}/gu)?.length ?? 0) >= 2 ? Number(m[1] ?? m[2]) - l.page : null;
  };
  const offs = new Map<number, Set<number>>();
  for (const l of lines) {
    const o = edge(l) ? folioOff(l) : null;
    if (o === null) continue;
    if (!offs.has(o)) offs.set(o, new Set());
    offs.get(o)!.add(l.page);
  }
  let usualOff: number | null = null;
  for (const [o, ps] of offs) if (ps.size >= Math.max(4, pages * 0.3) && (usualOff === null || ps.size > offs.get(usualOff)!.size)) usualOff = o;
  // and the same header truncated (OCR missed the rest: "GAME 1: A. CHERNIN")
  const headerKeys = new Set<string>();
  for (const l of lines) {
    if (!edge(l)) continue;
    if ((folios.get(folio(l) ?? '') ?? 0) >= 3 || (usualOff !== null && folioOff(l) === usualOff)) headerKeys.add(textOf(l).replace(/\d+/g, '#'));
  }
  const halfHeader = (t: string) => {
    const key = t.replace(/\d+/g, '#');
    if (key.length < 10 || !/\p{L}{3}/u.test(key)) return false;
    for (const h of headerKeys) if (h.length > key.length && h.startsWith(key)) return true;
    return false;
  };
  // running header changing per book section, without page number (section moves, "1.e4 c5
  // 2.♘f3 e6" over the left column and "3.d4 cd4 4.♘d4 …" over the right): same top line on at least three pages
  // Only on image-based pages (digital PDFs are covered above); normalize all piece symbols,
  // since the shape cluster of the same piece varies from page to page.
  const scannedLine = (l: Line) => l.segs.every((s) => s.font.startsWith('ocr'));
  // paragraph-break gap: 1.55x the font size. On image-based pages it stays between 1.08
  // and 1.25x the book's line spacing, because measured font size alone does not reflect leading:
  // in a book with 1.53x line spacing, lines within a paragraph (gap 15.8 or 16.0 with threshold 16.0) split
  // randomly, while with 1.19x line spacing, paragraphs (gap 23.2 with threshold 23.25) failed to split
  const pitch = scanPitch(lines, base);
  const paraGap = (l: Line, prev: Line | null) => {
    const limit = 1.55 * Math.max(base, prev?.size ?? base);
    return pitch > 0 && prev !== null && scannedLine(prev) && scannedLine(l) ? Math.min(Math.max(limit, 1.08 * pitch), 1.25 * pitch) : limit;
  };
  const topKey = (l: Line) => textOf(l).replace(/[-]/g, '').replace(/\s+/g, '');
  const topPages = new Map<string, Set<number>>();
  for (const l of lines) {
    if (l.y < top.get(l.page)! - 1 || !scannedLine(l)) continue;
    const k = topKey(l);
    // (also short section header like "1 e4 e5" on odd pages: matching at the top of three pages is enough)
    if (k.length < 5) continue;
    if (!topPages.has(k)) topPages.set(k, new Set());
    topPages.get(k)!.add(l.page);
  }
  // (only at the y-position of headers on most pages: a section title lower down
  // also repeats in every section of the part but is body text)
  const scannedTops = [...top].filter(([p]) => lines.some((l) => l.page === p && scannedLine(l))).map(([, y]) => y).sort((a, b) => a - b);
  const usualTop = scannedTops.length ? scannedTops[scannedTops.length >> 1] : 0;
  // typical font size per image-based page: the reader measures sizes in each page image's scale, which
  // varies per page; using the book-wide base, on a 15% larger page every line with a bold word
  // became a heading and solutions broke into fragments
  const pageBase = new Map<number, number>();
  {
    const by = new Map<number, number[]>();
    for (const l of lines) if (scannedLine(l)) (by.get(l.page) ?? by.set(l.page, []).get(l.page)!).push(Math.round(l.size * 10) / 10);
    for (const [pg, xs] of by) if (xs.length >= 5) pageBase.set(pg, mode(xs));
  }
  const runningTop = (l: Line) => scannedLine(l) && l.y >= top.get(l.page)! - 1 && l.y >= usualTop - 1.5 * base && (topPages.get(topKey(l))?.size ?? 0) >= 3;
  // (image-based pages with bold text: main line is detected by stroke weight, not line geometry)
  const ppBold =Object.keys(roles).some((f) => f.startsWith('ocr-') && (roles[f] === 'main' || roles[f] === 'top'));
  const role = (font: string, text: string): FontRole => (roles[font] === 'piece' && text.trim().length > 2 ? 'prose' : (roles[font] ?? 'prose'));
  // legacy figurine fonts with Latin-1 / PUA symbols: collect (font, char) pairs appearing as pieces
  // (before a square or in promotion) and map them consistently to `DIGITAL_FIG_BASE` (U+F100-U+F1FF) document-wide
  const figChars = new Set<string>();
  for (const l of lines) {
    for (let i = 0; i < l.segs.length; i++) {
      const s = l.segs[i];
      if (s.font === SYMBOL_FONT || s.font.startsWith('ocr')) continue;
      const pieceFont = roles[s.font] === 'piece' || FIGURINE_FONT_RE.test(s.font);
      FONT_FIG_RE.lastIndex = 0;
      for (let m = FONT_FIG_RE.exec(s.text); m; m = FONT_FIG_RE.exec(s.text)) {
        const ch = m[0];
        if (!isMappableFig(ch)) continue;
        if (pieceFont) {
          if (FIGURINE_FONT_RE.test(s.font) || isFigPos(l.segs, i, l.size, ch, m.index)) figChars.add(`${s.font}\0${ch}`);
        } else if (/\p{Co}/u.test(ch) && isFigPos(l.segs, i, l.size, ch, m.index)) {
          figChars.add(`${s.font}\0${ch}`);
        }
      }
    }
  }
  // (a letter of a text font, only when every use of it in that font is before a square, at least 3 times:
  // never a letter of a word, such as a name with "ë")
  const letterFigs = new Map<string, number>();
  for (const l of lines) {
    for (const s of l.segs) {
      if (s.font === SYMBOL_FONT || s.font.startsWith('ocr')) continue;
      for (const m of s.text.matchAll(LETTER_FIG_RE)) {
        const key = `${s.font}\0${m[0]}`;
        if (letterFigs.get(key) === -1) continue;
        const fig = /(?:^|[\s(.…])$/.test(s.text.slice(0, m.index)) && AFTER_FIG_SQ_RE.test(s.text.slice(m.index + 1));
        letterFigs.set(key, fig ? (letterFigs.get(key) ?? 0) + 1 : -1);
      }
    }
  }
  for (const [key, n] of letterFigs) if (n >= 3) figChars.add(key);
  const figs = new Map<string, string>();
  const mapFig = (font: string, ch: string): string => {
    const key = `${font}\0${ch}`;
    let c = figs.get(key);
    if (!c) {
      if (figs.size >= 256) return ch;
      c = String.fromCharCode(DIGITAL_FIG_BASE + figs.size);
      figs.set(key, c);
    }
    return c;
  };
  // image-based pages, one-move-per-line books: the move number, White's move,
  // and Black's move are always at the same x. This recovers: a move line not detected as bold (the
  // weight of two thin glyphs, "♖e1", is not always measured) and an orphaned Black move ("c5" from
  // "1 ... c5": line detection missed both the number and the dots).
  const isMain = (s: Seg) => role(s.font, s.text) === 'main' || role(s.font, s.text) === 'top';
  const rowText = (l: Line) => l.segs.map((s) => s.text.trim()).join(' ');
  const pageLeft = new Map<number, number>();
  let moveIndent: number | null = null;
  let whiteX: number | null = null;
  let blackX: number | null = null;
  if (ppBold) {
    const xs = new Map<number, number[]>();
    for (const l of lines) {
      if (!xs.has(l.page)) xs.set(l.page, []);
      xs.get(l.page)!.push(Math.round(l.x));
    }
    for (const [p, v] of xs) pageLeft.set(p, mode(v));
    const usualOf = (v: number[]): number | null => {
      if (v.length < 20) return null;
      const m = mode(v.map((x) => Math.round(x / 4)));
      return v.filter((x) => Math.abs(Math.round(x / 4) - m) <= 1).length >= v.length * 0.6 ? m * 4 : null;
    };
    const starts: number[] = [];
    const white: number[] = [];
    const black: number[] = [];
    for (const l of lines) {
      if (!l.segs.some(isMain) || !PP_MOVE_ROW_RE.test(rowText(l))) continue;
      const off = pageLeft.get(l.page)!;
      starts.push(l.x - off);
      // (move positions relative to their line's move number: the page may be scanned skewed)
      // (from the end of the number: the number always starts at the same x and the move follows, so two digits shift
      // right; and from spans, not the line: in the right column only the line's x is shifted)
      if (l.segs.length === 3 && /^[.…\s]+$/.test(l.segs[1].text)) black.push(l.segs[2].x - l.segs[0].end);
      else if (l.segs.length === 2) white.push(l.segs[1].x - l.segs[0].end);
    }
    moveIndent = usualOf(starts);
    if (moveIndent !== null && moveIndent < 2 * base) moveIndent = null;
    whiteX = usualOf(white);
    blackX = usualOf(black);
  }
  /** move number of the game's last move-line: page and x */
  let lastNum: { page: number; x: number; end: number; num: string; white: boolean } | null = null;
  // image-based page: uppercase title in bold or heavy text at body size ("QUICK REPERTOIRE",
  // "COMPLETE GAMES": font size alone does not distinguish it)
  const capsLine = (l: Line) => ppBold && !l.diagram && l.segs.every((s) => /^ocr-[bh]$/.test(s.font)) && /^[\p{Lu}\d\s.,:'’&–-]{4,40}$/u.test(textOf(l)) && /\p{Lu}{4}/u.test(textOf(l));
  // section title at the top of an image page ("1.e4 c5 2.♘f3 e6 3.d4 cd4" / "4.♘d4 ♘c6 5.♘b5 d6
  // 6.♗f4 e5" / "QUICK REPERTOIRE", top right): the part's moves with the uppercase title below. Column
  // layout places it at the start of the right column, after all the left-column text. It belongs at the top of
  // the page, title first (the new section starts from it) followed by its moves.
  let seq = all;
  if (ppBold) {
    for (let k = 0; k < seq.length; k++) {
      const h = seq[k];
      if (!capsLine(h) || h.y < top.get(h.page)! - 9 * base) continue;
      // bold move lines directly above it (up to 6: "Part 11 1.e4 c5 2.♘f3 e6 rare lines" / "3.b4" /
      // "3.b3" / "3.c4" / "3.♘c3"; a diagram in between does not count)
      const block: number[] = [];
      let below = h;
      for (let j = k - 1; j >= 0 && block.length < 6; j--) {
        const l = seq[j];
        if (l.page !== h.page) break;
        if (l.diagram) continue;
        if (!l.segs.every(isMain) || !/\d\.\s?\S/.test(textOf(l)) || l.y <= below.y || l.y - below.y > 2.6 * base) break;
        block.unshift(j);
        below = l;
      }
      if (!block.length) continue;
      // (not the end of a game with a reference below: "… 66.a7 ♖g1 0-1" / "ENDING 22", or in a few-line snip
      // where everything is "at the top"; section header moves have no game result)
      if (block.some((j) => /(?:^|\s)(?:1[-–]0|0[-–]1|½[-–]½|1\/2[-–]1\/2)(?=\s|$)/.test(rowText(seq[j])))) continue;
      const first = seq.findIndex((l) => l.page === h.page);
      const rest = seq.filter((_, j) => j !== k && !block.includes(j));
      rest.splice(first, 0, h, ...block.map((j) => seq[j]));
      seq = rest;
    }
  }
  // a diagram in a different column from its text, with a label above it ("Diagram 10-2") that the text repeats on its own
  // line where the position applies: the board goes in before the reference and not at the height of its top, where
  // it cut the solution in half ("2...♔c6 3.♔a7 ♔c7!" stayed before the board and the main line was lost). The label above
  // the board is dropped (also from the line where it stuck to the text of the other column); the reference stays.
  {
    const LABEL_RE = /^Diagram\s?(?:Ex\.\s?)?\d{1,3}\s?-\s?\d{1,3}/;
    const squeeze = (t: string) => t.replace(/\s+/g, '');
    for (const d of seq.filter((l) => l.diagram)) {
      // (the label in the board's column, a little above it; lines of the other column may come between)
      const lab = seq.find((l) => l.page === d.page && !l.diagram && scannedLine(l) && Math.abs(l.x - d.x) <= 2 * base && l.y >= d.y && l.y - d.y <= 2.5 * base);
      if (!lab) continue;
      const m = LABEL_RE.exec(textOf(lab));
      if (!m) continue;
      const key = squeeze(m[0]);
      const refs = seq.filter((l) => l !== lab && l.page === d.page && !l.diagram && scannedLine(l) && Math.abs(l.x - d.x) > 3 * base && squeeze(textOf(l)) === key);
      if (refs.length !== 1) continue;
      // the pieces of the label at the start of the line
      let n = 0;
      let got = '';
      while (n < lab.segs.length && got.length < key.length) got += squeeze(lab.segs[n++].text);
      if (got !== key) continue;
      const rest = lab.segs.slice(n).filter((g, i) => i > 0 || g.text.trim());
      const next = seq.filter((l) => l !== d);
      if (rest.length) next[next.indexOf(lab)] = { ...lab, x: rest[0].x, segs: rest };
      else next.splice(next.indexOf(lab), 1);
      next.splice(next.indexOf(refs[0]), 0, d);
      seq = next;
    }
  }
  const out: Paragraph[] = [];
  let cur: Paragraph | null = null;
  let prev: Line | null = null;
  // indentation of the paragraph's last line (the first line often has its own indentation)
  let lastIndent = 0;
  for (const l of seq) {
    if (l.diagram) {
      cur = { page: l.page, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: l.diagram };
      out.push(cur);
      prev = l;
      continue;
    }
    if (ppBold) {
      fixDotRow(l.segs, l.size);
      // Black's move without its move number, immediately after a White-only move line: it takes that line's
      // number. Alone in Black's move column ("c5" -> "1 … c5"), or with its ellipsis ("… exd5").
      const before = lastNum && lastNum.page === l.page && lastNum.white ? lastNum : null;
      if (before && l.segs.length === 1 && blackX !== null && isMain(l.segs[0]) && PP_MOVE_RE.test(l.segs[0].text.trim())) {
        const off = l.x - before.end;
        if (Math.abs(off - blackX) <= 4 && (whiteX === null || Math.abs(off - whiteX) > 6)) l.segs[0].text = `${before.num} … ${l.segs[0].text.trim()}`;
      } else if (before && l.segs.length === 2 && l.segs[0].text.trim() === '…' && PP_MOVE_RE.test(l.segs[1].text.trim())) {
        l.segs[0].text = `${before.num} …`;
      }
    }
    const t = textOf(l);
    if (!t) continue;
    // page number or repeating header
    if (/^\d{1,4}$/.test(t) || (pages > 8 && edge(l) && (repeated.get(t.replace(/\d+/g, '#')) ?? 0) > pages * 0.3 && t.length < 80)) continue;
    if (edge(l) && (folios.get(folio(l) ?? '') ?? 0) >= 3) continue;
    if (usualOff !== null && edge(l) && folioOff(l) === usualOff) continue;
    if (edge(l) && l.y >= top.get(l.page)! - 1 && halfHeader(t)) continue;
    if (runningTop(l)) continue;
    // (in OCR, size is derived from word boxes, so it needs a larger difference; a line without letters
    // from the Latin/Greek/Cyrillic alphabet or a move line mid-game is not treated as a heading by glyph height)
    const scan = scannedLine(l);
    const rt = scan ? rowText(l) : t;
    const hasLetter = !scan || /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u.test(rt);
    const midMove =
      scan &&
      /^(?:(?:[2-9]|\d{2,3})\s?\.(?:\s?\.\.)?|1\s?(?:\.\.\.|…))\s?[KQRBNa-h-O0]/.test(rt) &&
      /(?:[a-h][1-8]|[0O][-–][0O])/.test(rt) &&
      !/\b(?!O-O)[A-Za-z]{4,}\b/.test(rt)
        ? (rt.match(/(?:^|\s)\d{1,3}\s?\.(?:\s?\.\.)?\s?[KQRBNa-h-O0]/g)?.length ?? 0) >= 2
          ? 'multi'
          : 'single'
        : false;
    const headScale = l.segs.every((s) => s.font === 'ocr') || midMove === 'single' ? 1.35 : 1.12;
    const heading = hasLetter && midMove !== 'multi' && (capsLine(l) || l.size > (scan ? Math.max(base, pageBase.get(l.page) ?? base) : base) * headScale);
    // line with image symbols only ("⩲" wrapped to the next line after "15.♕xa7"): paragraph continuation
    const symbolsOnly = l.segs.every((s) => s.font === SYMBOL_FONT || !s.text.trim()) && cur !== null && !cur.diagram && !cur.heading;
    const caption = !symbolsOnly && (l.segs.every((s) => role(s.font, s.text) === 'caption' || roles[s.font] === 'piece') || /^(position after|(analysis )?diagram)\b/i.test(t));
    const indent = Math.round(l.x) - left;
    const gap = prev && prev.page === l.page ? prev.y - l.y : Infinity;
    // across a page break, the paragraph continues if the previous one did not end (no period) with the same style and indentation
    const runsHere = joinSegs(l.segs, l.size, role, roles['ocr-b'] === 'main', figChars, mapFig);
    const moveLine = (x: Line | null) => !ppBold && x !== null && !x.diagram && x.segs.every((s) => s.font === 'ocr') && OCR_MOVE_LINE_RE.test(textOf(x));
    // image page: game header ("Game 1", "GAME 12 - ...") stays its own paragraph so the following
    // lines (players, place-year, moves) stay separate and get parsed by `gameHeadOf`
    const gameLine = (x: Line | null) =>
      x !== null && !x.diagram && scannedLine(x) && /^game\s*\d{1,3}(?:$|\s*[:–—■-]\s*\S|\s+\p{Lu}\p{Ll}?\.\p{Lu})/iu.test(rowText(x));
    if (moveLine(l)) for (const r of runsHere) r.main = true;
    // image page: a line with only a move number and one or two moves where part of it is bold is all mainline
    // (stroke weight of a single two-letter word, "c6", isn't always measured: "3 … c6" used to drop the move)
    // (or none bold, but matching the indentation of the game's moves)
    const moveRow = ppBold && PP_MOVE_ROW_RE.test(rowText(l));
    const atMoveIndent = moveIndent !== null && (Math.abs(l.x - (pageLeft.get(l.page) ?? left) - moveIndent) <= 5 || (lastNum !== null && lastNum.page === l.page && Math.abs(l.x - lastNum.x) <= 3));
    if (moveRow && (runsHere.some((r) => r.main) || atMoveIndent)) lastNum = { page: l.page, x: l.x, end: l.x + (l.segs[0].end - l.segs[0].x), num: l.segs[0].text.trim(), white: l.segs.length === 2 && /^[0-9]{1,3}$/.test(l.segs[0].text.trim()) };
    if (moveRow && (runsHere.some((r) => r.main) || atMoveIndent) && runsHere.some((r) => !r.main)) {
      const top = runsHere.some((r) => r.top);
      for (const r of runsHere) {
        r.main = true;
        if (top) r.top = true;
      }
    }
    const carry =
      prev !== null &&
      prev.page !== l.page &&
      cur !== null &&
      !cur.heading &&
      !cur.caption &&
      (Math.abs(Math.round(l.x) - left - cur.indent) <= 4 || Math.abs(Math.round(l.x) - left - lastIndent) <= 4) &&
      !/[.:!?\]]\s*$/.test(cur.runs.map((r) => r.text).join('')) &&
      (cur.runs[cur.runs.length - 1]?.main ?? false) === (runsHere.find((r) => r.text.trim())?.main ?? false) &&
      !/^[A-Za-z]{1,2}\d{0,2}(?:\.\d{1,2}){0,3}\)/.test(t);
    // move split across a line break in a column with stretched line spacing (typesetting that spreads the column to the bottom: step
    // 20.5 instead of 16.2, above the paragraph threshold, "20.hxg" / "6 Qxa2"): a paragraph cannot end mid-move
    const lastRun = cur && cur.runs.length ? cur.runs[cur.runs.length - 1] : undefined;
    const cutAcross =
      prev !== null &&
      prev.page === l.page &&
      lastRun !== undefined &&
      gap < 3 * Math.max(base, prev.size) &&
      brokenMove(lastRun.text.trimEnd(), runsHere.find((r) => r.text.trim())?.text.trimStart() ?? '') >= 0;
    const newPara =
      !symbolsOnly &&
      (!cur ||
      Boolean(cur.diagram) ||
      centered(l) ||
      (prev !== null && centered(prev)) ||
      moveLine(l) ||
      moveLine(prev) ||
      gameLine(l) ||
      gameLine(prev) ||
      // image page: section with a dotted label ("A. 8.a3", "B1. 11.f4"), and lines of the
      // section index before it ("A. 8.a3 - page 79")
      (ppBold && /^[A-Z]\d{0,2}[a-z]?\.\s*\d{1,3}\.\S/.test(t)) ||
      // start of a solution or game: "859. Laurent Fressinet - Vladimir Kramnik, Paris 2016"
      /^\d{1,4}[.)]\s+\p{Lu}[^\d]{0,60}?\s[–—-]\s\p{Lu}/u.test(t) ||
      heading ||
      caption ||
      cur.heading ||
      cur.caption ||
      (gap > paraGap(l, prev) && !carry && !cutAcross) ||
      (prev !== null && prev.page !== l.page && /^[A-Za-z]{1,2}\d{0,2}(?:\.\d{1,2}){0,3}\)\s/.test(t)) ||
      (Math.abs(indent - cur.indent) > 4 && /^[A-Za-z]{1,2}\d{0,2}(?:\.\d{1,2}){0,3}\)/.test(t)));
    const runs = runsHere;
    // (move split across a line break: start index in the paragraph's last span, or -1)
    let glue = -1;
    if (newPara) {
      cur = { page: l.page, indent, heading, caption, runs: [], text: '', ...(centered(l) ? { centered: true } : {}) };
      out.push(cur);
    } else if (cur && cur.runs.length) {
      // paragraph continuation on the next line: space, or joining a hyphenated word
      const last = cur.runs[cur.runs.length - 1];
      const next = runs.find((r) => r.text.trim())?.text.trimStart() ?? '';
      const cut = brokenMove(last.text.trimEnd(), next);
      if (/\S-$/.test(last.text) && (/(?:^|[^\p{L}])\p{L}-$|\d-$/u.test(last.text) || /^\p{Lu}/u.test(next) || (/(?:^|[\s.…])[0O]-(?:[0O]-)?$/.test(last.text) && /^[0O]/.test(next)))) {
        // keep the hyphen, no space: "d-" "pawn", "f1-" "bishop", "e7-" "e5", "Vasiukov-" "Gheorghiu", castling "10.0-" "0"
      } else if (/[a-zα-ω]-$/i.test(last.text) && /^[a-zα-ω]/.test(next)) last.text = last.text.slice(0, -1);
      else if (/[\uF100-\uF1FF]$/.test(last.text) && AFTER_FIG_SQ_RE.test(next)) {
        // piece symbol at end of line before a square on the next: no space
      } else if (cut >= 0) {
        // move split across a line break: no space
        last.text = last.text.trimEnd();
        glue = cut;
      } else if (!/\s$/.test(last.text)) last.text += ' ';
      (cur.lineStarts ??= []).push(cur.runs.reduce((n, r) => n + r.text.length, 0));
    }
    for (const run of runs) {
      // move split across a line break: strip leading spaces and keep it in one span; if weight
      // changes there ("15.♖" regular, "xf1 c4" bold), its prefix joins the continuation, like the move number in `tokenize`
      const r = glue >= 0 ? { ...run, text: run.text.trimStart() } : run;
      if (glue >= 0 && !r.text) continue;
      const prevRun = cur!.runs[cur!.runs.length - 1];
      if (glue >= 0 && prevRun && (prevRun.main !== r.main || Boolean(prevRun.top) !== Boolean(r.top))) {
        r.text = prevRun.text.slice(glue) + r.text;
        prevRun.text = prevRun.text.slice(0, glue);
        if (!prevRun.text) cur!.runs.pop();
      }
      glue = -1;
      const last = cur!.runs[cur!.runs.length - 1];
      if (last && last.main === r.main && Boolean(last.top) === Boolean(r.top)) last.text += r.text;
      else cur!.runs.push({ ...r });
    }
    lastIndent = indent;
    prev = l;
  }
  for (const p of out) p.text = p.runs.map((r) => r.text).join('');
  return out;
}

/**
 * Book using German notation (Sf3, Dd1-e2, Td8: `hasGermanPieceNotation`, contributed by R. L.): piece letters
 * are converted to English before the parser, across digital text, OCR, and snips. Positions and styles are preserved.
 */
export function normalizePdfNotation(paragraphs: Paragraph[]): Paragraph[] {
  if (!hasGermanPieceNotation(paragraphs.map((p) => p.text).join('\n'))) return paragraphs;
  return paragraphs.map((p) => {
    if (!p.runs.length) return p;
    const runs = germanRuns(p.runs);
    return { ...p, runs, text: runs.map((r) => r.text).join('') };
  });
}

/** The entire book split into paragraphs. */
export async function readPdfBook(file: string, opts: ReadOptions = {}): Promise<PdfBook> {
  const { title, author, pages, lines, ocrPages, boards } = await readPdfLines(file, opts);
  const fonts = fontRoles(lines);
  return { title, author, pages, paragraphs: normalizePdfNotation(toParagraphs(lines, fonts)), fonts, ocrPages, boards };
}

/** A rectangle on a page ("Snip"): in fractions of the displayed page, 0-1 from top-left. */
export interface PdfClip {
  page: number;
  box: { x: number; y: number; w: number; h: number };
}

/**
 * A page item (`pw` × `ph` pt) inside `box`: checked by its center. Item y points upward:
 * baseline for text, top edge for a diagram (square of width `w`).
 */
export function insideBox(box: PdfClip['box'], pw: number, ph: number): (it: Item) => boolean {
  return (it) => {
    const cx = (it.x + it.w / 2) / pw;
    const cy = (it.diagram ? ph - it.y + it.w / 2 : ph - it.y - it.size * 0.35) / ph;
    return cx >= box.x && cx <= box.x + box.w && cy >= box.y && cy <= box.y + box.h;
  };
}

/**
 * "Snip" on a digital PDF: the PDF's own text within each rectangle, in order and without OCR (preserving
 * figurines and bold mainline moves as in the PDF), along with diagrams (font or image) and
 * inline symbol images inside it. Font roles are inferred across all snip pages, not
 * just their selected items (in a few lines, bold moves may outnumber prose).
 * `null`: a rectangle has no valid text (scanned page, garbage text, or empty), so
 * snips are read from their images instead. Also `null` when using the page reader (PP-OCR) or when text moves are
 * unreadable (piece glyphs missing ToUnicode, or Acrobat/ABBYY OCR text).
 */
export async function readPdfClips(file: string, clips: PdfClip[], opts: Pick<ReadOptions, 'signal' | 'diagramNet' | 'ppocr'> = {}): Promise<PdfBook | null> {
  const lib = await loadPdfjs();
  const task = openDocument(lib, file);
  const net = opts.diagramNet === undefined ? findDiagramNet() : opts.diagramNet;
  const pack = opts.ppocr === undefined ? findPpocr() : opts.ppocr;
  // garbled moves: under 60% of words containing a square are clean moves (as in `textWarning`), for
  // `min` or more words (almost never happens in clean digital books, with 12 across their pages)
  const badMoves = (s: { squares: number; clean: number }, min: number) => s.squares >= min && s.clean < s.squares * 0.6;
  const scan = { squares: 0, clean: 0 };
  const crops: Array<Gray | null> | undefined = net ? [] : undefined;
  const cells: Cell[][] = [];
  try {
    const doc = await task.promise.catch((e: unknown) => {
      throw openError(e);
    });
    /** each page once (even with multiple snips): its items and lines for font role detection */
    const pages = new Map<number, { rest: Item[]; diagrams: Item[]; syms: Item[]; boards: Item[]; pics: Array<ReturnType<typeof imageRect>>; pw: number; ph: number }>();
    const whole: Line[] = [];
    const lines: Line[] = [];
    for (const c of clips) {
      if (opts.signal?.aborted) throw new Error('aborted');
      let d = pages.get(c.page);
      if (!d) {
        if (!Number.isInteger(c.page) || c.page < 1 || c.page > doc.numPages) return null;
        const page = await doc.getPage(c.page);
        try {
          const vp = page.getViewport({ scale: 1 });
          const view = vp.transform as Mat;
          const { diagrams, rest } = findDiagrams(textItems(lib, await page.getTextContent().catch(() => null), view, vp.height));
          if (textQuality(rest) !== 'good') return null;
          const imgs = await pageImages(lib, page).catch(() => []);
          // scanned page with hidden OCR text: an image covers the page
          if (imgs.some((im) => Math.abs(im.ctm[0] * im.ctm[3] - im.ctm[1] * im.ctm[2]) > vp.width * vp.height * 0.5)) return null;
          const mt = moveTokens(rest.map((it) => it.str).join(' '));
          scan.squares += mt.squares;
          scan.clean += mt.clean;
          const syms = await symbolItems(lib, page, view, vp.height).catch(() => []);
          const boards = (await pictureBoards(imgs, view, vp.width, vp.height, cells, crops)).items;
          // large images (not glyph-sized symbols): striped scan page, background, diagrams
          const pics = imgs.map((im) => imageRect(im.ctm, view)).filter((r) => r.w > 40 && r.h > 40);
          d = { rest, diagrams, syms, boards, pics, pw: vp.width, ph: vp.height };
          pages.set(c.page, d);
          whole.push(...pageLines([...rest, ...diagrams, ...syms], c.page));
        } finally {
          page.cleanup();
        }
      }
      const inside = insideBox(c.box, d.pw, d.ph);
      const rest = d.rest.filter(inside);
      const boards = d.boards.filter(inside);
      const diags = d.diagrams.filter(inside);
      if (!rest.length && !boards.length && !diags.length) return null;
      // text over image (hidden OCR layer above a scan): even a few garbled moves suffice (puzzle
      // page); with clean moves the text is kept (digital books with a background image behind text)
      if (pack && rest.length) {
        const { pics, ph } = d;
        const onPic = rest.filter((it) => {
          const cx = it.x + it.w / 2;
          const cy = ph - it.y - it.size * 0.35;
          return pics.some((r) => cx >= r.x0 && cx <= r.x0 + r.w && cy >= r.y0 && cy <= r.y0 + r.h);
        });
        if (onPic.length * 2 >= rest.length && badMoves(moveTokens(rest.map((it) => it.str).join(' ')), 4)) return null;
      }
      lines.push(...pageLines([...annotateDiagrams(boards, rest), ...diags, ...boards, ...d.syms.filter(inside)], c.page));
    }
    // garbled moves on snip pages: fall back to image reading via the page reader
    if (pack && badMoves(scan, 12)) return null;
    const fonts = fontRoles(whole);
    const boards = await finishBoards(lines, cells, net, crops, opts.signal);
    return { title: '', author: '', pages: doc.numPages, paragraphs: normalizePdfNotation(toParagraphs(lines, fonts)), fonts, ocrPages: 0, boards };
  } finally {
    await task.destroy();
  }
}

/** A rectangle within the image (clamped to its bounds). */
export function cropGray(img: Gray, x0: number, y0: number, x1: number, y1: number): Gray {
  const a = Math.max(0, Math.floor(x0));
  const b = Math.max(0, Math.floor(y0));
  const w = Math.max(1, Math.min(img.w, Math.ceil(x1)) - a);
  const h = Math.max(1, Math.min(img.h, Math.ceil(y1)) - b);
  const px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) px.set(img.px.subarray((b + y) * img.w + a, (b + y) * img.w + a + w), y * w);
  return { w, h, px };
}
