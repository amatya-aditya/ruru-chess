// Orientation and position selection for the diagram package (`diagramnet-worker.ts`). Without coordinates, the
// package infers from pawns whether the diagram is from Black's side; in endgames (e.g. a black pawn on the 2nd
// rank and a white one on the 4th) this wrongly flips the entire position 180°. Pawn-based flipping is kept only in a clear
// opening/middlegame.
import { validPlacement } from './diagrams.ts';

/** Subset needed from the package's `recognize()` response. */
export interface NetResult {
  /** first FEN field, from White's side (with the orientation chosen by the package) */
  placement?: string;
  /** the 8 image ranks from top to bottom ('.' = empty square) */
  grid?: string[];
  orientation?: string;
  orientationSource?: string;
}

/** Candidate position recognition (auto grid or provided grid) for selection by square occupancy. */
export interface NetPickCandidate {
  placement: string;
  confidence: number;
  /** the 8 ranks in image order (if provided by the package) */
  grid?: string[];
  orientation?: string;
}

/**
 * Choose between automatic recognition (`auto`) and the second attempt with our own grid (`grid`) based on
 * independent 64-square occupancy (`occ`, in image order): a valid placement (`validPlacement`) wins first,
 * then the lowest mismatch total (`miss` missed occupied + `extra` false pieces on empty squares),
 * and on a tie the higher confidence (defaulting to `auto`).
 */
export function pickNetBoard(auto: NetPickCandidate | null, grid: NetPickCandidate | null, occ: readonly boolean[]): NetPickCandidate | null {
  if (!auto) return grid;
  if (!grid) return auto;
  if (auto.placement === grid.placement) return grid.confidence > auto.confidence ? grid : auto;
  const vA = validPlacement(auto.placement);
  const vG = validPlacement(grid.placement);
  if (vA !== vG) return vG ? grid : auto;
  const eA = occError(auto, occ);
  const eG = occError(grid, occ);
  if (eG !== eA) return eG < eA ? grid : auto;
  return grid.confidence > auto.confidence ? grid : auto;
}

function imageCells(c: NetPickCandidate): string[] {
  const g = c.grid;
  if (Array.isArray(g) && g.length === 8 && g.every((row) => typeof row === 'string' && row.length === 8)) return [...g.join('')];
  const cells = c.placement.replace(/\//g, '').replace(/[1-8]/g, (d) => '.'.repeat(Number(d))).split('');
  return c.orientation === 'black' ? cells.reverse() : cells;
}

function occError(c: NetPickCandidate, occ: readonly boolean[]): number {
  const cells = imageCells(c);
  if (cells.length !== 64 || occ.length !== 64) return 128;
  let err = 0;
  for (let i = 0; i < 64; i++) {
    const has = cells[i] !== '.';
    if (occ[i] !== has) err++;
  }
  return err;
}

/**
 * Return the package position unless it flipped solely from pawns (`orientationSource: 'pawns'`) when the diagram is
 * not clearly from Black's side: in that case use the position as shown in the image (White at bottom). With
 * coordinates or text (`'coordinates'`, `'text'`), the package position is always kept.
 */
export function netPlacement(r: NetResult): string | undefined {
  const g = r.grid;
  if (r.orientation !== 'black' || r.orientationSource !== 'pawns') return r.placement;
  if (!Array.isArray(g) || g.length !== 8 || g.some((row) => typeof row !== 'string' || row.length !== 8)) return r.placement;
  if (blackSide(g)) return r.placement;
  return g.map((row) => row.replace(/\.+/g, (m) => String(m.length))).join('/');
}

/** Opening/middlegame from Black's side: ≥ 4 pawns per side, black pawns on average ≥ 1.5 ranks lower. */
function blackSide(grid: string[]): boolean {
  const white: number[] = [];
  const black: number[] = [];
  grid.forEach((row, r) => {
    for (const ch of row) if (ch === 'P') white.push(r);
    else if (ch === 'p') black.push(r);
  });
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  return white.length >= 4 && black.length >= 4 && mean(black) - mean(white) >= 1.5;
}
