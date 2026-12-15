/**
 * Extract page diagrams from its image (PdfPanel → POST /api/book/page-diagrams): boards are located with
 * `findBoards` and each position is read by the diagram package when installed, otherwise from piece shapes
 * (pieces.ts; weaker with few diagrams and without the rest of the book). `single`: the user cropped a single
 * diagram region manually.
 */
import { diagramFen } from '../../core/bookparse.ts';
import { validPlacement } from './diagrams.ts';
import { DiagramNet, findDiagramNet, netLanes, readWith, type NetBoard, type NetCrop } from './diagramnet.ts';
import { cropGray } from './pdf.ts';
import { placements, readBoards } from './pieces.ts';
import { align, boardCells, checkerScore, findBoards, integral, resize, type BoardBox, type Gray } from './vision.ts';

export interface PageDiagram {
  /** in the submitted image, in pixels: the 64 squares, excluding the border */
  box: { x: number; y: number; w: number; h: number };
  /** first field of the FEN, from White's perspective */
  placement: string;
  /** FEN with White to move (castling rights when king and rook are on their starting squares) */
  fen: string;
  /** one king per color, no pawns on the 1st/8th rank, etc. */
  valid: boolean;
  /** from the diagram package or from piece shapes */
  source: 'net' | 'shapes';
}

/** Positions of the snips (with margin around the board); null where none was found. */
export type NetRead = (crops: NetCrop[]) => Promise<Array<NetBoard | null>>;

export async function pageDiagrams(src: Gray, opts: { single?: boolean; read?: NetRead | null } = {}): Promise<PageDiagram[]> {
  // small image (e.g. cropped region): upscale so each square has enough pixels (as in pdf.ts)
  const k = Math.min(3, Math.max(1, 800 / Math.max(src.w, src.h)));
  const img = k > 1.3 ? resize(src, Math.round(src.w * k), Math.round(src.h * k)) : src;
  const f = img.w / src.w;
  const weak: BoardBox[] = [];
  let boxes = findBoards(img, Math.max(48, Math.min(img.w, img.h) * 0.08), weak);
  // board-like regions rejected by findBoards: second, more exhaustive alignment
  const centre = (b: BoardBox) => ({ x: b.x + b.side / 2, y: b.y + (b.h ?? b.side) / 2 });
  const holds = (o: BoardBox, p: { x: number; y: number }) => p.x > o.x && p.x < o.x + o.side && p.y > o.y && p.y < o.y + (o.h ?? o.side);
  const extra: BoardBox[] = [];
  for (const w of weak) {
    if (boxes.some((o) => holds(o, centre(w)) || holds(w, centre(o)))) continue;
    const b = searchBoard(img, w);
    if (b) extra.push(b);
  }
  if (extra.length) boxes = [...boxes, ...extra].sort((p, q) => (Math.abs(p.y - q.y) < p.side / 2 ? p.x - q.x : p.y - q.y));
  // cropped region with no detected board: use the whole region (grid-aligned if possible)
  let whole = false;
  if (opts.single) {
    boxes = boxes.sort((a, b) => b.side - a.side).slice(0, 1);
    if (!boxes.length) {
      boxes = [align(integral(img, 0, 0, img.w, img.h), { x: 0, y: 0, side: img.w, h: img.h }, true).b];
      whole = true;
    }
  }
  if (!boxes.length) return [];
  const high = (b: BoardBox) => b.h ?? b.side;
  const boards = readBoards(boxes.map((b) => boardCells(img, b)));
  if (opts.read) {
    // (snip with 10% margin, as in package tests; user's full region as-is)
    // (using our box grid, for cases where the package fails to locate the board itself, e.g. very light gray squares)
    const crops = boxes.map((b, i): NetCrop => {
      const [x0, y0] = whole ? [0, 0] : [Math.max(0, Math.floor(b.x - b.side * 0.1)), Math.max(0, Math.floor(b.y - b.side * 0.1))];
      const c = whole ? img : cropGray(img, x0, y0, b.x + b.side * 1.1, b.y + high(b) + b.side * 0.1);
      const line = (from: number, len: number) => Array.from({ length: 9 }, (_, k) => from + (k * len) / 8);
      return {
        ...c,
        grid: { xs: line(b.x - x0, b.side), ys: line(b.y - y0, high(b)) },
        ...(whole ? {} : { occ: boards.cluster[i].map((cl) => cl >= 0) }),
      };
    });
    const read = await opts.read(crops);
    boards.fixed = new Map(read.flatMap((r, i) => (r ? [[i, r.placement] as [number, string]] : [])));
  }
  const pl = placements(boards);
  const px = (v: number) => Math.round(v / f);
  return boxes.map((b, i) => ({
    box: { x: px(Math.max(0, b.x)), y: px(Math.max(0, b.y)), w: px(b.side), h: px(high(b)) },
    placement: pl[i],
    fen: diagramFen(pl[i], 'w'),
    valid: validPlacement(pl[i]),
    source: boards.fixed?.has(i) ? 'net' : 'shapes',
  }));
}

/**
 * Recover a board in a region kept as "weak" by findBoards: e.g. a font diagram with very light gray squares,
 * a thin frame with an inner white margin, and gaps between ranks. In those cases `align` hill-climbing starts
 * from the frame and gets stuck early; here we first search a grid of positions and sizes (1/8-square step)
 * and `align` continues from the best match. Null: still not board-like enough (same criterion as findBoards).
 */
function searchBoard(img: Gray, w: BoardBox): BoardBox | null {
  const h = w.h ?? w.side;
  const st = w.side / 64;
  const dk = integral(img, w.x - w.side * 0.1, w.y - h * 0.1, w.side * 1.2, h * 1.2);
  const score = (s: ReturnType<typeof checkerScore>) => (s.dark - s.light) * s.ok;
  let best = { b: w, s: checkerScore(dk, w) };
  // (the border is usually outside the squares: favor smaller sizes over larger ones)
  for (let dx = -3; dx <= 3; dx++)
    for (let dy = -3; dy <= 3; dy++)
      for (let dw = -6; dw <= 2; dw++)
        for (let dh = -6; dh <= 2; dh++) {
          const b: BoardBox = { x: w.x + dx * st, y: w.y + dy * st, side: w.side + dw * st, h: h + dh * st };
          if (Math.abs(b.h! - b.side) > 0.06 * b.side) continue;
          const s = checkerScore(dk, b);
          if (score(s) > score(best.s)) best = { b, s };
        }
  const { b, s } = align(dk, best.b, true);
  return s.ok >= (s.dark - s.light > 0.15 ? 0.75 : 0.85) && s.dark - s.light >= 0.06 ? b : null;
}

/** How long the diagram package stays open while idle. */
const IDLE_MS = 120_000;
let warm: { entry: string; nets: DiagramNet[]; timer: ReturnType<typeof setTimeout> | null } | null = null;

/** Close package worker processes kept alive between pages. */
export function closeWarm(): void {
  if (!warm) return;
  if (warm.timer) clearTimeout(warm.timer);
  for (const n of warm.nets) n.close();
  warm = null;
}
process.once('exit', closeWarm);

/**
 * Keep the diagram package warm between pages (model loading is costly each time): reuse the same workers
 * across requests, closing after 2 min idle. Null: the package is not installed.
 */
export function warmReader(): NetRead | null {
  const entry = findDiagramNet();
  if (warm && warm.entry !== entry) closeWarm();
  if (!entry) return null;
  return async (crops) => {
    warm ??= { entry, nets: [], timer: null };
    const w = warm;
    if (w.timer) clearTimeout(w.timer);
    w.timer = null;
    const lanes = netLanes(crops.length);
    w.nets = w.nets.filter((n) => !n.closed);
    while (w.nets.length < lanes) w.nets.push(new DiagramNet(entry));
    try {
      return await readWith(w.nets.slice(0, lanes), crops);
    } finally {
      if (warm === w) {
        w.timer = setTimeout(closeWarm, IDLE_MS);
        w.timer.unref();
      }
    }
  };
}
