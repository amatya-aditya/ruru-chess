/** Pure tactics trainer logic: line positions, keyboard move input, move numbering, day streak, Storm bonus. */
import { Position } from '../../core/chess.ts';
import { legalUci, positionAt, standardUci } from '../../core/puzzle.ts';
import type { Color, CompactPuzzle } from './api.ts';

/** Everything the solver needs from a puzzle (full or compact). */
export interface LinePuzzle {
  id: string;
  fen: string;
  moves: string[];
  pre: boolean;
  color: Color;
  rating: number;
}

export const sideToMove = (fen: string): Color => (fen.split(' ')[1] === 'b' ? 'black' : 'white');

/** Compact puzzle from fast modes -> solver puzzle (`pre`: opponent moves first). */
export function fromCompact(c: CompactPuzzle): LinePuzzle {
  return { id: c.id, fen: c.fen, moves: c.moves, pre: sideToMove(c.fen) !== c.color, color: c.color, rating: c.rating };
}

/** The solver's first ply in the line. */
export const firstSolverPly = (p: Pick<LinePuzzle, 'pre'>): number => (p.pre ? 1 : 0);

/** FEN after `ply` moves of the line. */
export function fenAt(p: Pick<LinePuzzle, 'fen' | 'moves'>, ply: number): string {
  return positionAt(p.fen, p.moves, ply).fen();
}

/** Move code for `uci` in `fen` (0 if illegal); also accepts castling as "king captures rook". */
export function moveCode(fen: string, uci: string): number {
  try {
    return legalUci(Position.fromFen(fen), uci);
  } catch {
    return 0;
  }
}

/** Position after a move (null if the move is illegal). */
export function playUci(fen: string, uci: string): { fen: string; move: number; san: string } | null {
  const pos = Position.fromFen(fen);
  const m = legalUci(pos, uci);
  if (!m) return null;
  const san = pos.san(m);
  pos.makeMove(m);
  return { fen: pos.fen(), move: m, san };
}

/** Board move (from, to, promotion) in standard UCI. */
export function boardUci(fen: string, from: number, to: number, promo: number): string | null {
  const pos = Position.fromFen(fen);
  const m = pos.findMove(from, to, promo);
  return m ? standardUci(m) : null;
}

/** Greek piece letters (Ρ king, Β queen, Π rook, Α bishop, Ι knight) -> English SAN letters. */
const GREEK_PIECES: Record<string, string> = { Ρ: 'K', Β: 'Q', Π: 'R', Α: 'B', Ι: 'N' };

/**
 * Keyboard move input: SAN (Nf3, exd5, O-O, 0-0, including Greek piece letters)
 * or UCI (g1f3, e7e8q). Returns standard UCI or null if illegal / ambiguous.
 */
export function parseTypedMove(fen: string, text: string): string | null {
  let t = text.trim().replace(/[!?+#]+$/, '');
  if (!t) return null;
  t = t.replace(/^0-0-0$/, 'O-O-O').replace(/^0-0$/, 'O-O').replace(/^o-o-o$/i, 'O-O-O').replace(/^o-o$/i, 'O-O');
  if (GREEK_PIECES[t[0]]) t = GREEK_PIECES[t[0]] + t.slice(1);
  let pos: Position;
  try {
    pos = Position.fromFen(fen);
  } catch {
    return null;
  }
  if (/^[a-h][1-8][a-h][1-8][qrbnQRBN]?$/.test(t)) {
    const m = legalUci(pos, t.toLowerCase());
    if (m) return standardUci(m);
  }
  // promotion without "=" (e8Q) and lowercase leading piece letter (nf3) are accepted
  const variants = [t, t.replace(/([a-h][18])([QRBN])$/i, (_, s: string, p: string) => `${s}=${p.toUpperCase()}`)];
  // (pawn first: "bxc3" is a pawn capture when the b-pawn can take, otherwise a bishop)
  if (/^[nbrqk][a-h1-8x]/.test(t)) variants.push(t[0].toUpperCase() + t.slice(1));
  for (const v of variants) {
    const m = pos.parseSan(v);
    if (m) return standardUci(m);
  }
  return null;
}

export interface MoveLabel {
  /** "9." for White, "9..." for Black's first move, empty for Black's subsequent moves */
  num: string;
  san: string;
}

/** Numbering of SAN moves from a position (FEN). */
export function moveLabels(fen: string, sans: readonly string[]): MoveLabel[] {
  const parts = fen.split(' ');
  let white = parts[1] !== 'b';
  let num = Number(parts[5]) || 1;
  return sans.map((san, i) => {
    const label: MoveLabel = { num: white ? `${num}.` : i === 0 ? `${num}…` : '', san };
    if (!white) num++;
    white = !white;
    return label;
  });
}

/** "8...O-O" or "9.Bxh7+": a single move with its move number. */
export function moveText(fen: string, san: string): string {
  const [l] = moveLabels(fen, [san]);
  return `${l.num}${l.san}`;
}

/** YYYY-MM-DD (local time), matching the server's `localDay`. */
export function localDay(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Consecutive days with puzzles up to today. If none have been solved today yet, the streak counts up to
 * yesterday (not "lost" before the day ends).
 */
export function dayStreak(days: Iterable<string>, now: number): number {
  const set = new Set(days);
  const d = new Date(now);
  d.setHours(12, 0, 0, 0);
  if (!set.has(localDay(d.getTime()))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (set.has(localDay(d.getTime()))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

/**
 * Bonus seconds earned in Storm when the correct streak reaches `combo` (Lichess:
 * 5 -> 3s, 12 -> 5s, 20 -> 7s, 30 -> 10s, then 10s more every 10 correct).
 */
export function stormBonus(combo: number, levels: ReadonlyArray<readonly [number, number]>): number {
  if (!levels.length || combo <= 0) return 0;
  for (const [at, s] of levels) if (combo === at) return s;
  const [lastAt, lastS] = levels[levels.length - 1];
  return combo > lastAt && (combo - lastAt) % 10 === 0 ? lastS : 0;
}

/** Progress of the correct streak toward the next bonus (0..1) and how many seconds it awards. */
export function comboProgress(combo: number, levels: ReadonlyArray<readonly [number, number]>): { value: number; next: number; bonus: number } {
  if (!levels.length) return { value: 0, next: 0, bonus: 0 };
  let prev = 0;
  for (const [at, s] of levels) {
    if (combo < at) return { value: (combo - prev) / (at - prev), next: at, bonus: s };
    prev = at;
  }
  const [lastAt, lastS] = levels[levels.length - 1];
  const step = (combo - lastAt) % 10;
  return { value: step / 10, next: combo - step + 10, bonus: lastS };
}

/** «2:05» / «0:09». */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Solve time for display: "12s" / "1:05". */
export function duration(ms: number, el: boolean): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return el ? `${s} δευτ.` : `${s} s`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
