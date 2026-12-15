/**
 * Page layout of scanned pages: PP-DocLayout-S (PaddlePaddle, Apache-2.0; ONNX, 4.9 MB) finds the regions of a page
 * image (text, titles, images, tables, running heads, page numbers…), and an XY-cut turns them into column cells in
 * reading order. `pdf.ts` (`pageLines`) orders the page's lines by these cells on pages where it finds no column gutter
 * of its own (scanned two-page spreads and columns it missed, where lines of both columns were read as one).
 *
 * The model runs in the reader's worker (`ppocr-worker.ts`) next to PP-OCR. Input: the page resized to 480×480
 * (bilinear, no keep-ratio), ImageNet mean/std; `scale_factor` brings the boxes back to page pixels. Output rows
 * `[class, score, x0, y0, x1, y1]` (NMS inside the model, score ≥ 0.3), then `num`.
 *
 * XY-cut: a vertical gap that crosses all regions of a part splits it into columns (left to right); elements that
 * span the gutter (titles, wide diagrams) split it into bands (top to bottom) first. Cells tile the area of the kept
 * regions, so ink the model missed inside that area still has a cell. Running heads, page numbers and footers are
 * left out of the cells (`furniture`).
 */
import { resize, type Gray } from './vision.ts';

/** model input side */
export const LAYOUT_SIDE = 480;

/** PP-DocLayout-S classes, in the order of the model's inference.yml */
export const LAYOUT_CLASSES = [
  'paragraph_title',
  'image',
  'text',
  'number',
  'abstract',
  'content',
  'figure_title',
  'formula',
  'table',
  'table_title',
  'reference',
  'doc_title',
  'footnote',
  'header',
  'algorithm',
  'footer',
  'seal',
  'chart_title',
  'chart',
  'formula_number',
  'header_image',
  'footer_image',
  'aside_text',
] as const;

/** page furniture: running heads, page numbers, footers */
const FURNITURE = new Set<string>(['number', 'header', 'footer', 'header_image', 'footer_image']);

/** regions below this score are ignored */
const MIN_SCORE = 0.45;

/** A region of the page: class (index into `LAYOUT_CLASSES`), score, and its box in page pixels. */
export type Region = [cls: number, score: number, x0: number, y0: number, x1: number, y1: number];
/** A rectangle in page pixels: [x0, y0, x1, y1], y down. */
export type Rect = [number, number, number, number];

/** The model's two inputs for a grayscale page: the image tensor [1, 3, 480, 480] and `scale_factor` [1, 2]. */
export function layoutInput(img: Gray): { image: Float32Array; scale: Float32Array } {
  const n = LAYOUT_SIDE;
  const r = resize(img, n, n);
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  const image = new Float32Array(3 * n * n);
  for (let c = 0; c < 3; c++) for (let i = 0; i < n * n; i++) image[c * n * n + i] = (r.px[i] / 255 - mean[c]) / std[c];
  return { image, scale: new Float32Array([n / img.h, n / img.w]) };
}

/** The model's detections (rows of 6, the first `num` valid) as regions inside a `w`×`h` page, score ≥ 0.45. */
export function regionsOf(dets: ArrayLike<number>, num: number, w: number, h: number): Region[] {
  const out: Region[] = [];
  for (let i = 0; i < num; i++) {
    const [c, s, x0, y0, x1, y1] = Array.from({ length: 6 }, (_, k) => Number(dets[i * 6 + k]));
    if (s >= MIN_SCORE) out.push([Math.round(c), s, Math.max(0, x0), Math.max(0, y0), Math.min(w, x1), Math.min(h, y1)]);
  }
  return out;
}

/** Intervals inside (lo, hi) covered by no span, at least `minGap` wide (not the outer margins). */
export function gaps(spans: Array<[number, number]>, lo: number, hi: number, minGap: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let end: number | null = null;
  for (const [a, b] of [...spans].sort((p, q) => p[0] - q[0] || p[1] - q[1])) {
    if (end !== null && a - end >= minGap && end > lo && a < hi) out.push([end, a]);
    end = end === null ? b : Math.max(end, b);
  }
  return out;
}

/**
 * Cut position inside the gap (a, b) of a projection `profile`: the row/column with the least ink (text the model did
 * not box is never cut in two), nearest the middle among equals.
 */
export function place(profile: ArrayLike<number>, a: number, b: number): number {
  const lo = Math.max(0, Math.floor(a));
  const hi = Math.min(profile.length - 1, Math.ceil(b));
  if (hi <= lo) return (a + b) / 2;
  let best = lo;
  let bestCost = Infinity;
  for (let i = lo; i <= hi; i++) {
    const cost = profile[i] * 1000 + Math.abs(i - (a + b) / 2);
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  return best;
}

/** Dark pixels of the page (Otsu threshold), with column and row profiles of any rectangle. */
export class Ink {
  readonly w: number;
  readonly h: number;
  private dark: Uint8Array;

  constructor(img: Gray) {
    this.w = img.w;
    this.h = img.h;
    const hist = new Float64Array(256);
    for (const v of img.px) hist[v]++;
    const total = img.px.length;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0;
    let wB = 0;
    let best = 0;
    let t = 127;
    for (let i = 0; i < 256; i++) {
      wB += hist[i];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += i * hist[i];
      const d = sumB / wB - (sum - sumB) / wF;
      const between = wB * wF * d * d;
      if (between > best) {
        best = between;
        t = i;
      }
    }
    this.dark = new Uint8Array(total);
    for (let i = 0; i < total; i++) this.dark[i] = img.px[i] <= t ? 1 : 0;
  }

  /** Ink per column (0..w-1) over rows [y0, y1). */
  cols(y0: number, y1: number): Float64Array {
    const out = new Float64Array(this.w);
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(this.h, Math.floor(y1)); y++) {
      const row = y * this.w;
      for (let x = 0; x < this.w; x++) out[x] += this.dark[row + x];
    }
    return out;
  }

  /** Ink per row (0..h-1) over columns [x0, x1). */
  rows(x0: number, x1: number): Float64Array {
    const out = new Float64Array(this.h);
    const a = Math.max(0, Math.floor(x0));
    const b = Math.min(this.w, Math.floor(x1));
    for (let y = 0; y < this.h; y++) {
      const row = y * this.w;
      let s = 0;
      for (let x = a; x < b; x++) s += this.dark[row + x];
      out[y] = s;
    }
    return out;
  }
}

/**
 * XY-cut of `boxes` inside `cell`: leaf cells in reading order. The cells tile `cell`. For the column gaps each box
 * is narrowed by `shrink` on both sides (the model's boxes reach a little into a narrow gutter).
 */
function cut(boxes: Rect[], cell: Rect, ink: Ink, minGap: number, shrink: number, depth = 0): Rect[] {
  const [x0, y0, x1, y1] = cell;
  if (boxes.length < 2 || depth > 8) return [cell];
  const mid = (b: Rect, i: 0 | 1) => (b[i] + b[i + 2]) / 2;
  // columns: a vertical gap through all boxes
  const xg = gaps(
    boxes.filter((b) => b[2] - b[0] > 2 * shrink).map((b) => [b[0] + shrink, b[2] - shrink]),
    Math.min(...boxes.map((b) => b[0])),
    Math.max(...boxes.map((b) => b[2])),
    minGap,
  );
  if (xg.length) {
    const cols = ink.cols(y0, y1);
    const edges = [x0, ...xg.map(([a, b]) => place(cols, a, b)), x1];
    const out: Rect[] = [];
    for (let i = 0; i + 1 < edges.length; i++) {
      const part = boxes.filter((b) => edges[i] <= mid(b, 0) && mid(b, 0) < edges[i + 1]);
      if (part.length) out.push(...cut(part, [edges[i], y0, edges[i + 1], y1], ink, minGap, shrink, depth + 1));
    }
    return out;
  }
  // bands: a gutter blocked only by a few wide elements (titles, wide diagrams) -> cut above and below them
  const lo = Math.min(...boxes.map((b) => b[0]));
  const hi = Math.max(...boxes.map((b) => b[2]));
  const width = hi - lo;
  const height = Math.max(...boxes.map((b) => b[3])) - Math.min(...boxes.map((b) => b[1]));
  let best: Rect[] | null = null;
  for (let k = 0; k <= 60; k++) {
    const xs = lo + 0.2 * width + (k / 60) * 0.6 * width;
    const span = boxes.filter((b) => b[0] < xs && xs < b[2]);
    const rest = boxes.filter((b) => !(b[0] < xs && xs < b[2]));
    const left = rest.filter((b) => b[2] <= xs).reduce((s, b) => s + b[3] - b[1], 0);
    const right = rest.filter((b) => b[0] >= xs).reduce((s, b) => s + b[3] - b[1], 0);
    if (span.length && left > 0.15 * height && right > 0.15 * height && (best === null || span.length < best.length)) best = span;
  }
  if (best === null) return [cell];
  const spanning = best;
  const yg = gaps(
    boxes.map((b) => [b[1], b[3]]),
    Math.min(...boxes.map((b) => b[1])),
    Math.max(...boxes.map((b) => b[3])),
    1,
  );
  // only the gaps right above or below a spanning element
  const rows = ink.rows(x0, x1);
  const cuts = yg.filter(([a, b]) => spanning.some((s) => Math.abs(s[1] - b) < 2 || Math.abs(s[3] - a) < 2)).map(([a, b]) => place(rows, a, b));
  if (!cuts.length) return [cell];
  const edges = [y0, ...cuts, y1];
  const out: Rect[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const part = boxes.filter((b) => edges[i] <= mid(b, 1) && mid(b, 1) < edges[i + 1]);
    if (part.length) out.push(...cut(part, [x0, edges[i], x1, edges[i + 1]], ink, minGap, shrink, depth + 1));
  }
  return out;
}

/**
 * Running head, page number or footer: by class, or a short line in the top 5% of the page (the model calls some
 * running heads titles).
 */
export function furniture(r: Region, h: number): boolean {
  return FURNITURE.has(LAYOUT_CLASSES[r[0]] ?? '') || (r[5] < 0.05 * h && r[5] - r[3] < 0.03 * h);
}

/**
 * Column cells of a page in reading order (page pixels), from its regions: empty when the page has no regions
 * other than furniture.
 */
export function layoutCells(regions: Region[], img: Gray, ink: Ink = new Ink(img)): Rect[] {
  const { w, h } = img;
  const keep = regions.filter((r) => !furniture(r, h)).map((r) => [r[2], r[3], r[4], r[5]] as Rect);
  if (!keep.length) return [];
  const furn = regions.filter((r) => furniture(r, h));
  const first = Math.min(...keep.map((k) => k[1]));
  const last = Math.max(...keep.map((k) => k[3]));
  const heads = furn.filter((f) => f[5] <= first + 2 && f[3] < 0.2 * h).map((f) => f[5]);
  const feet = furn.filter((f) => f[3] >= last - 2 && f[5] > 0.8 * h).map((f) => f[3]);
  const rows = heads.length || feet.length ? ink.rows(0, w) : null;
  const top = heads.length ? place(rows!, Math.max(...heads), first) : 0;
  const bottom = feet.length ? place(rows!, last, Math.min(...feet)) : h;
  return cut(keep, [0, top, w, bottom], ink, 0.002 * w, 0.003 * w)
    .filter((c) => c[2] - c[0] > 8 && c[3] - c[1] > 8)
    .map((c) => c.map((v) => Math.round(v)) as Rect);
}
