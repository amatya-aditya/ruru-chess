// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2012-2026 the lila authors (AGPL-3.0-or-later), https://github.com/lichess-org/lila
//   from lila: winning chances, move accuracy and game accuracy (volatility-weighted + harmonic mean)
// Translated to TypeScript and modified for Ruru Chess: 2026-12-05.
// License texts: LICENSE, licenses/AGPL-3.0.txt, licenses/NOTICES.txt
/**
 * Full game review from engine evaluations: per-move classification (book, !!, !, best, good,
 * ?!, ?, ??, missed win), accuracy and ACPL by side and phase, key moments with brief explanations, and Ruru's
 * summary. 100% deterministic (no LLM): identical inputs always produce identical output.
 *
 * Evaluations are from White's perspective; `evals[i]` is the position after i plies (0 = starting position).
 */
import { BISHOP, BLACK_BIT, F_CAPTURE, KNIGHT, NULL_MOVE, PAWN, Position, QUEEN, ROOK, START_FEN, moveTo } from './chess.ts';
import type { OpeningInfo } from './eco.ts';
import { materialCounts } from './material.ts';
import { coachMemory, coachMove, evalBand } from './coach.ts';

/** One engine line (from White's perspective). */
export interface EvalLine {
  cp: number | null;
  mate: number | null;
  uci: string[];
  san: string[];
}

export interface GameEval {
  ply: number;
  fen: string;
  cp: number | null;
  mate: number | null;
  depth: number;
  best: string[];
  bestUci: string[];
  /** the 2nd line (MultiPV 2), where analyzed */
  second?: EvalLine | null;
  /**
   * without its own search: `forced` single legal move (evaluation of the next position), `book` opening theory (evaluation
   * from the end of book, not for [%eval]), `mate` / `stalemate` game over
   */
  src?: 'forced' | 'book' | 'mate' | 'stalemate';
  /** re-checked at greater depth (pass 2) */
  deep?: boolean;
}

export type Sides = 'both' | 'white' | 'black';

// ---------------------------------------------------------------------------
// full game review speed presets (shared between server and app)

export type AnalysisPreset = 'fast' | 'normal' | 'deep';
export const ANALYSIS_PRESET_IDS: AnalysisPreset[] = ['fast', 'normal', 'deep'];
/** Search stops at depth or nodes (whichever comes first); time is only a safety cap. */
export interface SearchLimits {
  depth: number;
  nodes: number;
  movetime: number;
}
export interface PresetSpec {
  /** pass 1: full game */
  scan: SearchLimits;
  /** pass 2: key moments */
  deep: SearchLimits;
  /** engines without parallel processes (Lc0, Maia): fixed time per position in pass 1 (2.5× in pass 2) */
  movetime: number;
}
/**
 * Benchmarks 6/12/2026 (i7-10700F, 4 engines, 3 games of 60-71 plies): Stockfish 11 (~1.2M nodes/s on 1 thread)
 * hits the node limit: Fast 2.2-3.4s, Normal 5.8-8.7s, Deep 13-22s; Stockfish 19 "universal"
 * (~0.32M nodes/s) hits the time limit. More scan nodes (120k / 150k) did not catch more ?/??.
 */
export const ANALYSIS_PRESETS: Record<AnalysisPreset, PresetSpec> = {
  fast: { scan: { depth: 14, nodes: 90_000, movetime: 200 }, deep: { depth: 19, nodes: 600_000, movetime: 600 }, movetime: 250 },
  normal: { scan: { depth: 16, nodes: 250_000, movetime: 500 }, deep: { depth: 21, nodes: 1_500_000, movetime: 1500 }, movetime: 600 },
  deep: { scan: { depth: 18, nodes: 600_000, movetime: 1200 }, deep: { depth: 23, nodes: 4_000_000, movetime: 4000 }, movetime: 1500 },
};

/** How many critical moves pass 2 re-checks (each with the position before and after). */
export const DEEP_CHECKS = 8;

/** How many engine processes (1 thread each) run in parallel: up to 4, leaving 2 cores free. */
export function analysisWorkers(cpus: number): number {
  return Math.min(4, Math.max(1, cpus - 2));
}

/**
 * Parallel processes with depth/node limits are for alpha-beta engines only (Stockfish, etc.). Lc0 / Maia stays
 * on a single process with fixed time: its node counts mean something else and 4 neural nets together would choke the machine.
 */
export function parallelEngine(e: { path: string; args?: string[]; leela?: boolean; human?: unknown }): boolean {
  return !e.leela && !e.human && !/lc0|leela|maia/i.test([e.path, ...(e.args ?? [])].join(' '));
}
export type MoveClass = 'book' | 'brilliant' | 'great' | 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder' | 'missed';
export type Phase = 'opening' | 'middlegame' | 'endgame';
export interface Text {
  el: string;
  en: string;
}

export const MOVE_CLASSES: MoveClass[] = ['book', 'brilliant', 'great', 'best', 'good', 'inaccuracy', 'mistake', 'blunder', 'missed'];
const PHASES: Phase[] = ['opening', 'middlegame', 'endgame'];

export interface MoveReview {
  /** 1 = 1st ply of the game */
  ply: number;
  white: boolean;
  /** «24. Qxh7» / «24... Qxh7» */
  label: string;
  san: string;
  uci: string;
  /** null: side was not analyzed ("White / Black only" option) */
  cls: MoveClass | null;
  /** 3 !!, 1 !, 6 ?!, 2 ?, 4 ?? (0: none) */
  nag: number;
  phase: Phase;
  /** player's win-probability loss (0..2) and centipawn loss */
  wcLoss: number;
  cpLoss: number;
  /** move accuracy 0..100 (null for book moves) */
  accuracy: number | null;
  /** the best continuation from the position before the move, when another move was played */
  best: { uci: string[]; san: string[] } | null;
  before: { cp: number | null; mate: number | null };
  after: { cp: number | null; mate: number | null };
  reason: Text | null;
  /** Ruru's comment for the move (coach.ts; moves formatted as ⟨SAN⟩); null: side was not analyzed */
  coach: Text | null;
  /** the engine's best reply in the position after the move (the threat after a mistake); null: game over,
   * book move, or side not analyzed */
  reply: { uci: string; san: string } | null;
}

export interface SideReview {
  analysed: boolean;
  /** non-book moves */
  moves: number;
  accuracy: number | null;
  acpl: number | null;
  counts: Record<MoveClass, number>;
  phases: Record<Phase, number | null>;
}

export interface GameReview {
  moves: MoveReview[];
  white: SideReview;
  black: SideReview;
  sides: Sides;
  bookPlies: number;
  opening: OpeningInfo | null;
  /** key moments (ply), in game order */
  keyMoments: number[];
  summary: Text;
}

// ---------------------------------------------------------------------------
// win probabilities, losses, accuracy (lila)

/** Win probability in [-1, 1] from White's perspective (mate: ±1). */
export function winningChances(cp: number | null, mate: number | null): number {
  if (mate !== null) return mate > 0 ? 1 : mate < 0 ? -1 : 0;
  if (cp === null) return 0;
  return 2 / (1 + Math.exp(-0.00368208 * cp)) - 1;
}

const turnOfFen = (fen: string): number => (fen.split(' ')[1] === 'b' ? 1 : 0);

/** Win probability of an evaluated position (including mate / stalemate at game end). */
function wcOf(e: GameEval): number {
  if (e.src === 'mate') return turnOfFen(e.fen) === 0 ? -1 : 1;
  if (e.src === 'stalemate') return 0;
  return winningChances(e.cp, e.mate);
}

/** Centipawns in [-1000, 1000] (mate: ±1000). */
function cpOf(e: GameEval): number {
  if (e.src === 'mate') return turnOfFen(e.fen) === 0 ? -1000 : 1000;
  if (e.src === 'stalemate') return 0;
  if (e.mate !== null) return e.mate > 0 ? 1000 : e.mate < 0 ? -1000 : 0;
  return Math.max(-1000, Math.min(1000, e.cp ?? 0));
}

/** White's win percentage 0..100 as in lila (mate = ±1000 cp). */
function winPercent(e: GameEval): number {
  return 50 + 50 * winningChances(cpOf(e), null);
}

/** Single-move accuracy from the player's win percentages before and after (lila, with the +1 uncertainty term). */
export function moveAccuracy(before: number, after: number): number {
  if (after >= before) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * (before - after)) - 3.166924740191411;
  return Math.max(0, Math.min(100, raw + 1));
}

/**
 * NAG for a non-best move (0 = none). Must exceed both the win-probability threshold (as in
 * Lichess) and the centipawn loss; ?! is skipped in the first 10 plies. `ply`: 1 = White's 1st move.
 */
export function moveNag(wcLoss: number, cpLoss: number, ply: number, blundersOnly = false): number {
  if (wcLoss >= 0.3 && cpLoss >= 200) return 4;
  if (wcLoss >= 0.2 && cpLoss >= 100) return 2;
  if (wcLoss >= 0.1 && cpLoss >= 50 && ply > 10 && !blundersOnly) return 6;
  return 0;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
function stdDev(xs: number[]): number {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
}

/** Game accuracy (lila): (volatility-weighted mean + harmonic mean) / 2. */
function gameAccuracy(acc: Array<{ a: number; w: number }>): number | null {
  if (!acc.length) return null;
  const weighted = acc.reduce((s, x) => s + x.a * x.w, 0) / acc.reduce((s, x) => s + x.w, 0);
  const harmonic = acc.length / acc.reduce((s, x) => s + 1 / Math.max(1, x.a), 0);
  return Math.round(((weighted + harmonic) / 2) * 10) / 10;
}

/** Per-move weights (lila): standard deviation of win percentage over a surrounding window, clamped to [0.5, 12]. */
function volatilityWeights(wins: number[]): number[] {
  const moves = wins.length - 1;
  if (moves < 1) return [];
  const size = Math.max(2, Math.min(8, Math.floor(moves / 10)));
  const windows: number[][] = [];
  for (let i = 0; i < Math.min(size, wins.length) - 2; i++) windows.push(wins.slice(0, size));
  for (let i = 0; i + size <= wins.length; i++) windows.push(wins.slice(i, i + size));
  if (wins.length < size) windows.push(wins.slice());
  return windows.slice(0, moves).map((xs) => Math.max(0.5, Math.min(12, stdDev(xs))));
}

// ---------------------------------------------------------------------------
// material

const VALUE = [0, 1, 3, 3, 5, 9, 0];
const counts = new Int32Array(16);

/** Material of `color` minus opponent's material (pawn = 1). */
function balance(pos: Position, color: number): number {
  materialCounts(pos, counts);
  let w = 0;
  let b = 0;
  for (let t = PAWN; t <= QUEEN; t++) {
    w += counts[t] * VALUE[t];
    b += counts[t | BLACK_BIT] * VALUE[t];
  }
  return color === 0 ? w - b : b - w;
}

function pieceCounts(pos: Position): Int32Array {
  const c = new Int32Array(16);
  materialCounts(pos, c);
  return c;
}

/** Plays (on a copy) the moves while legal; returns the positions after each move. */
function playLine(pos: Position, uci: string[], max: number): Position[] {
  const p = pos.clone();
  const out: Position[] = [];
  for (const u of uci.slice(0, max)) {
    const m = p.parseUci(u);
    if (!m) break;
    p.makeMove(m);
    out.push(p.clone());
  }
  return out;
}

/**
 * Sacrifice: after the move and best reply, the player has ≥2 pawns less material than before, and (if the
 * line reaches) still two plies later, so not a simple trade. Not a sacrifice if the material was already
 * hanging before the move (opponent could capture it anyway; checked via a null move when not in check), nor
 * if on a short line the player recaptures immediately. Returns how much material was given up (0: not a sacrifice).
 */
export function sacrifice(before: Position, move: string, reply: string[]): number {
  const me = before.turn;
  const m0 = balance(before, me);
  const line = playLine(before, [move, ...reply], 4);
  if (line.length < 2) return 0;
  const drop1 = m0 - balance(line[1], me);
  if (drop1 < 2) return 0;
  if (line.length >= 4 && m0 - balance(line[3], me) < 2) return 0;
  const mv = before.parseUci(move);
  const cap = line[0].parseUci(reply[0]);
  if (!before.inCheck()) {
    const pass = before.clone();
    pass.makeMove(NULL_MOVE);
    const already = pass.parseUci(reply[0]);
    if (already && already & F_CAPTURE && moveTo(already) !== moveTo(mv)) return 0;
  }
  if (line.length < 4 && cap && line[1].isAttacked(moveTo(cap), me)) {
    const back = VALUE[line[1].board[moveTo(cap)] & 7];
    if (drop1 - back < 2) return 0;
  }
  return drop1;
}

const PIECE_EL = ['', 'ένα πιόνι', 'τον ίππο', 'τον αξιωματικό', 'τον πύργο', 'τη βασίλισσα'];
const PIECE_EN = ['', 'a pawn', 'the knight', 'the bishop', 'the rook', 'the queen'];

/**
 * What material the player loses by the move along the opponent's best line (up to 4 plies): "Loses a knight",
 * "Loses the exchange", or "Loses material (-2)". null: no material lost.
 */
export function materialLoss(before: Position, move: string, reply: string[]): (Text & { net: number }) | null {
  const me = before.turn;
  const line = playLine(before, [move, ...reply], 5);
  if (line.length < 2) return null;
  const end = line[line.length - 1];
  const net = balance(before, me) - balance(end, me);
  if (net < 1) return null;
  const c0 = pieceCounts(before);
  const c1 = pieceCounts(end);
  const myBit = me === 0 ? 0 : BLACK_BIT;
  const opBit = me === 0 ? BLACK_BIT : 0;
  const mine: number[] = [];
  const theirs: number[] = [];
  for (let t = PAWN; t <= QUEEN; t++) {
    for (let k = 0; k < c0[t | myBit] - c1[t | myBit]; k++) mine.push(t);
    for (let k = 0; k < c0[t | opBit] - c1[t | opBit]; k++) theirs.push(t);
  }
  if (!theirs.length && mine.length === 1) return { el: `Χάνει ${PIECE_EL[mine[0]]}`, en: `Loses ${PIECE_EN[mine[0]]}`, net };
  if (!theirs.length && mine.length === 2 && mine[0] === PAWN && mine[1] === PAWN) return { el: 'Χάνει δύο πιόνια', en: 'Loses two pawns', net };
  if (mine.length === 1 && mine[0] === ROOK && theirs.length === 1 && (theirs[0] === KNIGHT || theirs[0] === BISHOP)) return { el: 'Χάνει την ποιότητα', en: 'Loses the exchange', net };
  return { el: `Χάνει υλικό (−${net})`, en: `Loses material (−${net})`, net };
}

// ---------------------------------------------------------------------------
// opening theory, phases

/**
 * How many initial plies are book theory: the last ply (up to 40) that reaches an ECO opening book position; all
 * preceding plies also count as book (the book does not name every intermediate position). Only from the starting position.
 */
export function bookPlies(startFen: string, moves: string[], book: { lookup(hi: number, lo: number): OpeningInfo | null } | null, maxPly = 40): { plies: number; opening: OpeningInfo | null } {
  const key = (f: string) => f.split(' ').slice(0, 4).join(' ');
  if (!book || key(startFen) !== key(START_FEN)) return { plies: 0, opening: null };
  const p = Position.fromFen(startFen);
  let plies = 0;
  let opening: OpeningInfo | null = null;
  for (let k = 0; k < Math.min(moves.length, maxPly); k++) {
    const m = p.parseUci(moves[k]);
    if (!m) break;
    p.makeMove(m);
    const o = book.lookup(p.hashHi, p.hashLo);
    if (o) {
      plies = k + 1;
      opening = o;
    }
  }
  return { plies, opening };
}

/** Position phase: endgame with ≤6 pieces (excluding pawns/kings), opening in theory or up to move 15 with >10 pieces. */
function rawPhase(pos: Position, ply: number, book: number): number {
  materialCounts(pos, counts);
  let pieces = 0;
  for (let t = KNIGHT; t <= QUEEN; t++) pieces += counts[t] + counts[t | BLACK_BIT];
  if (pieces <= 6) return 2;
  if (ply <= book) return 0;
  return pos.fullmove <= 15 && pieces > 10 ? 0 : 1;
}

// ---------------------------------------------------------------------------
// texts

const lcFirst = (s: string) => s.charAt(0).toLocaleLowerCase() + s.slice(1);

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Analysis NAG symbols. */
export const NAG_TEXT: Record<number, string> = { 1: '!', 2: '?', 3: '!!', 4: '??', 6: '?!', 7: '□' };

// ---------------------------------------------------------------------------
// classification

export interface ReviewInput {
  startFen: string;
  /** the main line in UCI */
  moves: string[];
  evals: Array<GameEval | null>;
  sides?: Sides;
  /** how many initial plies are book theory (see bookPlies) */
  bookPlies?: number;
  opening?: OpeningInfo | null;
  names?: { white?: string; black?: string };
  /** η πλευρά του χρήστη, αν είναι δική του παρτίδα (από τα username του): «εσύ» / «ο αντίπαλός σου» στα σχόλια */
  me?: 'white' | 'black' | null;
  /** το αποτέλεσμα της παρτίδας (Result: 1-0, 0-1, 1/2-1/2), για την «Ιστορία της παρτίδας» */
  result?: string;
}

/** The 1st move of the engine line in the position after move `mv`, if legal there. */
function replyOf(pos: Position, mv: number, uci: string | undefined): { uci: string; san: string } | null {
  if (!uci) return null;
  const p = pos.clone();
  p.makeMove(mv);
  const r = p.parseUci(uci);
  return r ? { uci, san: p.san(r) } : null;
}

const EMPTY: GameEval = { ply: 0, fen: START_FEN, cp: null, mate: null, depth: 0, best: [], bestUci: [] };

function emptySide(analysed: boolean): SideReview {
  return {
    analysed,
    moves: 0,
    accuracy: null,
    acpl: null,
    counts: Object.fromEntries(MOVE_CLASSES.map((c) => [c, 0])) as Record<MoveClass, number>,
    phases: { opening: null, middlegame: null, endgame: null },
  };
}

export function reviewGame(inp: ReviewInput): GameReview {
  const sides = inp.sides ?? 'both';
  const book = Math.max(0, inp.bookPlies ?? 0);
  const n = Math.min(inp.moves.length, inp.evals.length - 1);
  const ev = (i: number): GameEval => inp.evals[i] ?? { ...EMPTY, ply: i };
  const pos = Position.fromFen(inp.startFen);
  const moves: MoveReview[] = [];
  const wins: number[] = [];
  for (let i = 0; i <= n; i++) wins.push(winPercent(ev(i)));
  const weights = volatilityWeights(wins);
  let phase = 0;
  let prevMove = 0;
  let prevFen: string | null = null;
  /** what Ruru has already told each side, and the evaluations after each of its moves (the game "thread") */
  const mem = [coachMemory(), coachMemory()];
  const trend: number[][] = [[], []];
  const story: StoryData = { wins, cps: [], mat: [balance(pos, 0)], motifs: [''], errors: [null], result: inp.result };
  for (let i = 0; i <= n; i++) story.cps.push(cpOf(ev(i)));
  for (let i = 1; i <= n; i++) {
    const uci = inp.moves[i - 1];
    const mv = pos.parseUci(uci);
    if (!mv) break;
    const white = pos.turn === 0;
    const san = pos.san(mv);
    const label = `${pos.fullmove}${white ? '.' : '...'} ${san}`;
    const before = ev(i - 1);
    const after = ev(i);
    const pov = white ? 1 : -1;
    const povB = pov * wcOf(before);
    const povA = pov * wcOf(after);
    const wcLoss = Math.max(0, povB - povA);
    const cpLoss = Math.min(1000, Math.max(0, pov * (cpOf(before) - cpOf(after))));
    phase = Math.max(phase, rawPhase(pos, i, book));
    const isBook = i <= book;
    const included = sides === 'both' || (sides === 'white') === white;
    const bestMv = before.bestUci[0] ? pos.parseUci(before.bestUci[0]) : 0;
    const isBest = bestMv !== 0 && bestMv === mv;
    const legal = pos.legalMoves().length;
    const recapture = Boolean(prevMove && mv & F_CAPTURE && prevMove & F_CAPTURE && moveTo(prevMove) === moveTo(mv));
    const wB = white ? wins[i - 1] : 100 - wins[i - 1];
    const wA = white ? wins[i] : 100 - wins[i];
    let cls: MoveClass | null = null;
    let nag = 0;
    let reason: Text | null = null;
    let err: StoryData['errors'][number] = null;
    if (included) {
      if (isBook) cls = 'book';
      else if (isBest || (cpLoss <= 15 && wcLoss < 0.03)) {
        const sec = before.second;
        const gap = sec ? povB - pov * winningChances(sec.cp, sec.mate) : 0;
        const sac = legal > 1 ? sacrifice(pos, uci, after.bestUci) : 0;
        if (sac && povA >= -0.1 && povB < 0.9 && (!sec || gap >= 0.1)) {
          cls = 'brilliant';
          nag = 3;
          reason = povA >= 0.5 ? { el: `Θυσία (−${sac}) που κερδίζει`, en: `A sacrifice (−${sac}) that wins` } : { el: `Θυσία (−${sac}) που κρατάει τη θέση`, en: `A sacrifice (−${sac}) that holds` };
        } else if (isBest && sec && gap >= 0.2 && legal > 2 && !recapture && povB > -0.5 && povB < 0.9) {
          cls = 'great';
          nag = 7;
          reason =
            povA >= 0.5
              ? { el: 'Η μόνη κίνηση που κερδίζει', en: 'The only winning move' }
              : povA >= 0.25
                ? { el: 'Η μόνη κίνηση που κρατάει το πλεονέκτημα', en: 'The only move that keeps the advantage' }
                : { el: 'Μοναδική κίνηση που κρατάει τη θέση', en: 'The only move that holds' };
        } else cls = isBest ? 'best' : 'good';
      } else {
        nag = moveNag(wcLoss, cpLoss, i);
        const missed = (nag === 2 || nag === 4) && povB >= 0.5 && povA <= 0.2;
        cls = missed ? 'missed' : nag === 4 ? 'blunder' : nag === 2 ? 'mistake' : nag === 6 ? 'inaccuracy' : 'good';
        if (nag) {
          const e = errorReason(pos, uci, before, after, white, missed);
          reason = e.text;
          err = { mate: e.mate, loss: e.loss };
        }
      }
    }
    const prev = moves.at(-1);
    const fen = pos.fen();
    const side = white ? 0 : 1;
    const c = cls
      ? coachMove(
          {
            fen,
            uci,
            cls,
            best: before.bestUci,
            reply: after.bestUci,
            before,
            after,
            prev: prev ? { uci: prev.uci, capture: Boolean(prevMove & F_CAPTURE), nag: prev.nag } : null,
            prevFen,
            trend: trend[side].slice(-3),
            phase: PHASES[phase],
            ply: i,
            opening: inp.opening,
            lastBook: isBook && i === book,
            firstOutOfBook: i === book + 1 && book > 0,
            reason,
            me: inp.me ? (inp.me === 'white' ? 0 : 1) : null,
          },
          mem[side],
        )
      : null;
    trend[side].push(story.cps[i]);
    story.motifs.push(c?.key ?? '');
    story.errors.push(err);
    moves.push({
      ply: i,
      white,
      label,
      san,
      uci: pos.moveToUci(mv),
      cls,
      nag,
      phase: PHASES[phase],
      wcLoss,
      cpLoss,
      accuracy: isBook ? null : Math.round(moveAccuracy(wB, wA) * 10) / 10,
      best: !isBest && before.bestUci.length ? { uci: before.bestUci, san: before.best } : null,
      before: { cp: before.cp, mate: before.mate },
      after: { cp: after.cp, mate: after.mate },
      reason,
      coach: c ? { el: c.el, en: c.en } : null,
      reply: included && !isBook ? replyOf(pos, mv, after.bestUci[0]) : null,
    });
    prevMove = mv;
    prevFen = fen;
    pos.makeMove(mv);
    story.mat.push(balance(pos, 0));
  }

  const side = (white: boolean): SideReview => {
    const analysed = sides === 'both' || (sides === 'white') === white;
    const s = emptySide(analysed);
    const mine = moves.filter((m) => m.white === white);
    for (const m of mine) if (m.cls) s.counts[m.cls]++;
    const played = mine.filter((m) => m.accuracy !== null);
    s.moves = played.length;
    if (!played.length) return s;
    const acc = (ms: MoveReview[]) => gameAccuracy(ms.map((m) => ({ a: m.accuracy!, w: weights[m.ply - 1] ?? 1 })));
    s.accuracy = acc(played);
    s.acpl = Math.round(played.reduce((a, m) => a + m.cpLoss, 0) / played.length);
    for (const ph of PHASES) s.phases[ph] = acc(played.filter((m) => m.phase === ph));
    return s;
  };
  const review: GameReview = {
    moves,
    white: side(true),
    black: side(false),
    sides,
    bookPlies: Math.min(book, moves.length),
    opening: inp.opening ?? null,
    keyMoments: keyMoments(moves),
    summary: { el: '', en: '' },
  };
  review.summary = ruruSummary(review, story, inp.names, inp.me);
  return review;
}

/**
 * Mistake explanation: checkmate, missed mate, material, missed win, or simply how the position changed (in words: "from equal to
 * lost"). Also, for the "Game Story", whether it allowed checkmate or what material it loses.
 */
function errorReason(pos: Position, uci: string, before: GameEval, after: GameEval, white: boolean, missed: boolean): { text: Text; mate: boolean; loss: Text | null } {
  const pov = white ? 1 : -1;
  const mateA = after.mate !== null ? pov * after.mate : null;
  const mateB = before.mate !== null ? pov * before.mate : null;
  let r: Text | null = null;
  let loss: (Text & { net: number }) | null = null;
  const mate = mateA !== null && mateA < 0;
  if (mate) r = { el: `Επιτρέπει ματ σε ${-mateA}`, en: `Allows mate in ${-mateA}` };
  else if (mateB !== null && mateB > 0 && !(mateA !== null && mateA > 0)) r = { el: `Χάνει το ματ σε ${mateB}`, en: `Misses mate in ${mateB}` };
  else r = loss = materialLoss(pos, uci, after.bestUci);
  const a = evalBand(before, pov);
  const b = evalBand(after, pov);
  const shift: Text = a.el === b.el ? { el: `η θέση μένει ${b.el}`, en: `the position stays ${b.en}` } : { el: `από ${a.el} σε ${b.el}`, en: `from ${a.en} to ${b.en}` };
  let text: Text;
  // for a missed win what matters is losing the win, not a pawn in the line: material is mentioned only for a minor piece or more
  if (missed) text = r && (!loss || loss.net >= 3) ? { el: `Χαμένη νίκη: ${lcFirst(r.el)}`, en: `Missed win: ${lcFirst(r.en)}` } : { el: `Χαμένη νίκη: ${shift.el}`, en: `Missed win: ${shift.en}` };
  else text = r ?? (a.el === b.el ? { el: `Χάνει έδαφος (${shift.el})`, en: `Loses ground (${shift.en})` } : { el: `Η θέση πέφτει ${shift.el}`, en: `The position goes ${shift.en}` });
  return { text, mate, loss };
}

/** 4-6 critical moments: missed wins, blunders, mistakes, !!, ! (and inaccuracies if fewer than 4). */
function keyMoments(moves: MoveReview[]): number[] {
  const score = (m: MoveReview): number => {
    switch (m.cls) {
      case 'missed':
        return 1 + m.wcLoss;
      case 'blunder':
        return 0.8 + m.wcLoss;
      case 'brilliant':
        return 0.7;
      case 'mistake':
        return 0.5 + m.wcLoss;
      case 'great':
        return 0.4;
      default:
        return 0;
    }
  };
  const main = moves.filter((m) => score(m) > 0).sort((a, b) => score(b) - score(a) || a.ply - b.ply);
  const picked = main.slice(0, 6);
  if (picked.length < 4) {
    const extra = moves.filter((m) => m.cls === 'inaccuracy').sort((a, b) => b.wcLoss - a.wcLoss || a.ply - b.ply);
    picked.push(...extra.slice(0, 4 - picked.length));
  }
  return picked.map((m) => m.ply).sort((a, b) => a - b);
}

/** "Game Story" data, per ply (0 = starting position). */
interface StoryData {
  /** White's win percentage 0..100 */
  wins: number[];
  /** evaluation from White's perspective, centipawns in [-1000, 1000] (checkmate: ±1000) */
  cps: number[];
  /** White's material minus Black's */
  mat: number[];
  /** Ruru's comment type (`allowsFork`, `hanging`…) */
  motifs: string[];
  /** for mistakes: whether they allowed checkmate and what material they lose (from classification) */
  errors: Array<{ mate: boolean; loss: Text | null } | null>;
  /** Game Result, if known */
  result?: string;
}

/**
 * "Game Story" thresholds in win percentage (0..100) for the side: `edge` clear advantage (≈ +1.5), `won` winning position
 * (≈ +3), `even` / `level`: the position became (nearly) equal again (≈ +1 / +0.5).
 */
const STORY = { edge: 63, won: 75, even: 60, level: 55 };

/** One of the tactics detected by coach.ts, as a label for the "Game Story". */
const TACTIC: Record<string, Text> = {
  allowsFork: { el: 'πιρούνι', en: 'a fork' },
  allowsPin: { el: 'κάρφωμα', en: 'a pin' },
  allowsSkewer: { el: 'σούβλα', en: 'a skewer' },
  allowsDiscovered: { el: 'ανακαλυπτική επίθεση', en: 'a discovered attack' },
  allowsTrap: { el: 'παγίδευση κομματιού', en: 'a trapped piece' },
};

/** «+3,3» / «−0,9» */
function fmtCp(cp: number, el: boolean): string {
  const s = `${cp > 0 ? '+' : cp < 0 ? '−' : ''}${(Math.abs(cp) / 100).toFixed(1)}`;
  return el ? s.replace('.', ',') : s;
}

/**
 * The "Game Story": how the game unfolded and where it was decided, derived solely from the eval curve, material, phases,
 * mistakes, and result. First matching scenario: big turnaround, built advantage lost, decided
 * in the endgame, decided by a single mistake / tactical blow, gradual buildup and clean conversion, balanced to the end.
 * `turn`: the turning-point move it referenced (-1: none).
 */
function gameStory(r: GameReview, d: StoryData): { el: string; en: string; turn: number } | null {
  const { wins, cps } = d;
  const n = wins.length - 1;
  if (n < 2) return null;
  const pw = (i: number, white: boolean) => (white ? wins[i] : 100 - wins[i]);
  const no = (ply: number) => parseInt(r.moves[Math.max(0, ply - 1)]?.label ?? '1', 10) || 1;
  const S = (white: boolean) => (white ? { el: 'τα Λευκά', en: 'White', gen: 'των Λευκών' } : { el: 'τα Μαύρα', en: 'Black', gen: 'των Μαύρων' });
  const up = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);
  const mv = (m: MoveReview) => `${m.label}${NAG_TEXT[m.nag] ?? ''}`;
  const at = (ply: number): Text => ({ el: `στην ${no(ply)}η κίνηση`, en: `on move ${no(ply)}` });
  const upTo = (ply: number): Text => (Math.abs(cps[ply]) >= 1000 ? at(ply) : { el: `έως ${fmtCp(cps[ply], true)} ${at(ply).el}`, en: `up to ${fmtCp(cps[ply], false)} ${at(ply).en}` });
  const worst = (ms: MoveReview[]) => (ms.length ? ms.reduce((a, m) => (m.wcLoss > a.wcLoss ? m : a)) : null);
  /** the side's errors (?! ? ?? missed win) in plies (from, to] */
  const flagged = (white: boolean, from: number, to: number) => r.moves.filter((m) => m.white === white && m.ply > from && m.ply <= to && (m.nag === 2 || m.nag === 4 || m.nag === 6 || m.cls === 'missed'));
  const serious = (m: MoveReview) => m.cls === 'mistake' || m.cls === 'blunder' || m.cls === 'missed';
  const res = d.result;
  const winner: boolean | 'draw' | null = res === '1-0' ? true : res === '0-1' ? false : res === '1/2-1/2' ? 'draw' : wins[n] >= 85 ? true : wins[n] <= 15 ? false : null;

  // (a) big turnaround: first one side was winning, then the other
  let sw: { s: boolean; a: number; b: number } | null = null;
  for (const s of [true, false]) {
    const a = wins.findIndex((_, i) => pw(i, s) >= STORY.won);
    const b = a < 0 ? -1 : wins.findIndex((_, i) => i > a && pw(i, !s) >= STORY.won);
    if (b > 0 && (!sw || a < sw.a)) sw = { s, a, b };
  }
  if (sw) {
    const { s, a, b } = sw;
    let pk = a;
    for (let i = a; i < b; i++) if (pw(i, s) > pw(pk, s)) pk = i;
    const turn = worst(flagged(s, pk, b));
    let last = pk;
    for (let i = pk; i < (turn?.ply ?? b); i++) if (pw(i, s) >= STORY.edge) last = i;
    let even = -1;
    if (turn) for (let i = last + 1; i < turn.ply - 1 && even < 0; i++) if (pw(i, s) <= STORY.even) even = i;
    const o = !s;
    const tail: Text = winner === o ? { el: ', που τελικά κέρδισαν', en: `, and ${S(o).en} went on to win` } : winner === 'draw' ? { el: ', αν και η παρτίδα έληξε ισόπαλη', en: ', although the game ended in a draw' } : winner === s ? { el: `, αν και στο τέλος κέρδισαν ${S(s).el}`, en: `, though ${S(s).en} won in the end` } : { el: '', en: '' };
    return {
      el: `Μεγάλη ανατροπή: ${S(s).el} είχαν κερδισμένη θέση (${upTo(pk).el}), αλλά${even >= 0 ? ` το πλεονέκτημα χάθηκε σταδιακά (ίση θέση ${at(even).el}) και` : ''}${turn ? ` με το ${mv(turn)}` : ''} η παρτίδα γύρισε υπέρ ${S(o).gen}${tail.el}.`,
      en: `A big turnaround: ${S(s).en} had a winning position (${upTo(pk).en}), but${even >= 0 ? ` the advantage slipped away (level again ${at(even).en}) and` : ''}${turn ? ` with ${mv(turn)}` : ''} the game turned in ${S(o).en}'s favour${tail.en}.`,
      turn: turn?.ply ?? -1,
    };
  }

  // (b) built advantage lost: clear advantage for ≥6 plies that was not converted into a win
  for (const s of [true, false]) {
    for (let i = 0; i <= n; i++) {
      if (pw(i, s) < STORY.edge) continue;
      let j = i;
      let pk = i;
      while (j < n && pw(j + 1, s) >= STORY.even) {
        j++;
        if (pw(j, s) > pw(pk, s)) pk = j;
      }
      const e = wins.findIndex((_, x) => x > j && pw(x, s) <= STORY.level);
      const turn = e > 0 ? worst(flagged(s, pk, e)) : null;
      if (j - i + 1 >= 6 && pw(pk, s) >= 65 && turn && winner !== s) {
        const tail: Text = winner === 'draw' ? { el: '· η παρτίδα έληξε ισόπαλη', en: '; the game ended in a draw' } : winner === !s ? { el: `· τελικά κέρδισαν ${S(!s).el}`, en: `; in the end ${S(!s).en} won` } : { el: '', en: '' };
        const how: Text =
          turn.ply >= e
            ? { el: `με το ${mv(turn)} η θέση ισορρόπησε ξανά`, en: `after ${mv(turn)} the position was level again` }
            : { el: `από το ${mv(turn)} και μετά η θέση ισορρόπησε ξανά (${at(e).el})`, en: `from ${mv(turn)} on, the position levelled out again (${at(e).en})` };
        return {
          el: `${up(S(s).el)} έχτισαν καθαρό πλεονέκτημα (${upTo(pk).el}), αλλά δεν το αξιοποίησαν: ${how.el}${tail.el}.`,
          en: `${S(s).en} built a clear advantage (${upTo(pk).en}) but didn't make it count: ${how.en}${tail.en}.`,
          turn: turn.ply,
        };
      }
      i = j;
    }
  }

  if (winner === true || winner === false) {
    const w = winner;
    // (d) decided in the endgame: equal position when the endgame started, and up to the decisive mistake
    const eStart = r.moves.find((m) => m.phase === 'endgame')?.ply;
    if (eStart && Math.abs(wins[eStart - 1] - 50) <= 10) {
      const err = worst(r.moves.filter((m) => m.white !== w && m.ply >= eStart && serious(m)));
      if (err && wins.slice(eStart - 1, err.ply).every((x) => Math.abs(x - 50) < STORY.edge - 50)) {
        const aw = (w ? r.white : r.black).phases.endgame;
        const al = (w ? r.black : r.white).phases.endgame;
        const pct = (x: number) => `${Math.round(x)}%`;
        // endgame accuracies only if the game did not already start in an endgame (otherwise identical to overall accuracies)
        const acc = eStart > 1 && aw !== null && al !== null && aw > al + 3;
        return {
          el: acc ? `Ίση παρτίδα ως το φινάλε· εκεί ${S(w).el} έπαιξαν πιο ακριβώς (${pct(aw!)} έναντι ${pct(al!)}) και το ${mv(err)} έκρινε το αποτέλεσμα.` : `Ίση παρτίδα ως το φινάλε, όπου το ${mv(err)} έκρινε το αποτέλεσμα υπέρ ${S(w).gen}.`,
          en: acc ? `Level until the endgame, where ${S(w).en} played more accurately (${pct(aw!)} vs ${pct(al!)}) and ${mv(err)} decided the game.` : `Level until the endgame, where ${mv(err)} decided the game in ${S(w).en}'s favour.`,
          turn: err.ply,
        };
      }
    }
    // (c) decided by a single mistake: balanced until then, and afterward the winner did not let the chance slip
    const E = r.moves.find(
      (m) =>
        m.white !== w &&
        serious(m) &&
        pw(m.ply, w) >= STORY.won &&
        wins.slice(Math.max(0, m.ply - 7), m.ply).every((x) => Math.abs(x - 50) <= STORY.even - 50) &&
        wins.slice(m.ply).every((_, k) => pw(m.ply + k, w) >= STORY.edge),
    );
    if (E) {
      const key = d.motifs[E.ply] ?? '';
      const er = d.errors[E.ply];
      // "tactical" only with an actual detected tactic, checkmate, or material gain
      const desc: Text | null =
        er?.mate || key === 'allowsMate'
          ? { el: `το ${mv(E)} επέτρεψε ματ`, en: `${mv(E)} allowed mate` }
          : TACTIC[key]
            ? { el: `το ${mv(E)} επέτρεψε ${TACTIC[key].el}`, en: `${mv(E)} allowed ${TACTIC[key].en}` }
            : er?.loss
              ? { el: `το ${mv(E)} ${er.loss.el.replace(/^Χάνει/, 'έχασε')}`, en: `${mv(E)} ${er.loss.en.replace(/^Loses/, 'lost')}` }
              : key === 'hanging'
                ? { el: `το ${mv(E)} άφησε υλικό να χαθεί`, en: `${mv(E)} let material go` }
                : null;
      return {
        el: desc
          ? `Ισορροπημένη παρτίδα ως την ${no(E.ply)}η κίνηση· την έκρινε τακτικό χτύπημα: ${desc.el}, και ${S(w).el} δεν άφησαν την ευκαιρία.`
          : `Ισορροπημένη παρτίδα ως την ${no(E.ply)}η κίνηση· την έκρινε το λάθος ${mv(E)}, και ${S(w).el} δεν άφησαν την ευκαιρία.`,
        en: desc ? `Level until move ${no(E.ply)}; a tactical blow decided it: ${desc.en}, and ${S(w).en} took the chance.` : `Level until move ${no(E.ply)}; the mistake ${mv(E)} decided it, and ${S(w).en} took the chance.`,
        turn: E.ply,
      };
    }
    // (e) gradual buildup: equal material when the advantage became clear, no sudden mistake before, no winner mistake afterward
    const F = wins.findIndex((_, i) => pw(i, w) >= STORY.edge && wins.slice(i).every((_, k) => pw(i + k, w) >= STORY.level));
    if (F > 0) {
      const sudden = r.moves.some((m) => m.white !== w && m.ply <= F && (m.cls === 'blunder' || m.cls === 'missed' || m.wcLoss >= 0.3));
      const slip = r.moves.some((m) => m.white === w && m.ply > F && serious(m));
      if (Math.abs(d.mat[F]) <= 1 && !sudden && !slip) {
        return {
          el: `${up(S(w).el)} κέρδισαν με σταδιακό χτίσιμο: χωρίς ξαφνικό λάθος του αντιπάλου και με ίσο υλικό, το πλεονέκτημα έγινε καθαρό ως την ${no(F)}η κίνηση και μετατράπηκε καθαρά σε νίκη.`,
          en: `${S(w).en} won by building up gradually: with no sudden mistake by the opponent and level material, the advantage was clear by move ${no(F)} and was converted cleanly.`,
          turn: -1,
        };
      }
    }
  }

  // (f) balanced from start to finish
  if (winner !== true && winner !== false && wins.every((x) => Math.abs(x - 50) < STORY.edge - 50)) {
    return { el: 'Ισορροπημένη παρτίδα από την αρχή ως το τέλος: καμία πλευρά δεν πήρε καθαρό πλεονέκτημα.', en: 'A balanced game from start to finish: neither side ever got a clear advantage.', turn: -1 };
  }
  return null;
}

/**
 * Ruru's summary: who played more accurately, the "Game Story" (how it unfolded and where it was decided), or if no
 * scenario matches, where it was decided, the costliest mistake, what stood out, and how many mistakes occurred.
 */
function ruruSummary(r: GameReview, d: StoryData, names?: { white?: string; black?: string }, me?: 'white' | 'black' | null): Text {
  const el: string[] = [];
  const en: string[] = [];
  const who = (white: boolean) => {
    const nm = (white ? names?.white : names?.black)?.trim();
    const ok = nm && nm !== '?';
    const mine = me === (white ? 'white' : 'black');
    return {
      el: `${white ? 'Τα Λευκά' : 'Τα Μαύρα'}${mine ? ' (εσύ)' : ok ? ` (${nm})` : ''}`,
      en: `${white ? 'White' : 'Black'}${mine ? ' (you)' : ok ? ` (${nm})` : ''}`,
    };
  };
  const pct = (a: number) => `${Math.round(a)}%`;
  const w = r.white;
  const b = r.black;
  if (w.analysed && b.analysed && w.accuracy !== null && b.accuracy !== null) {
    if (Math.abs(w.accuracy - b.accuracy) < 3) {
      el.push(`Και οι δύο πλευρές έπαιξαν σε παρόμοιο επίπεδο (Λευκά ${pct(w.accuracy)}, Μαύρα ${pct(b.accuracy)}).`);
      en.push(`Both sides played at a similar level (White ${pct(w.accuracy)}, Black ${pct(b.accuracy)}).`);
    } else {
      const wb = w.accuracy > b.accuracy;
      const [hi, lo] = wb ? [w.accuracy, b.accuracy] : [b.accuracy, w.accuracy];
      el.push(`${who(wb).el} έπαιξαν πιο ακριβώς: ${pct(hi)} έναντι ${pct(lo)}.`);
      en.push(`${who(wb).en} played more accurately: ${pct(hi)} against ${pct(lo)}.`);
    }
  } else {
    const white = w.analysed;
    const s = white ? w : b;
    if (s.accuracy !== null) {
      el.push(`${who(white).el} έπαιξαν με ακρίβεια ${pct(s.accuracy)} (ACPL ${s.acpl}).`);
      en.push(`${who(white).en} played with ${pct(s.accuracy)} accuracy (ACPL ${s.acpl}).`);
    }
  }
  const errors = r.moves.filter((m) => m.cls === 'blunder' || m.cls === 'mistake' || m.cls === 'missed');
  const worst = errors.length ? errors.reduce((a, m) => (m.wcLoss > a.wcLoss ? m : a)) : null;
  const worstText = (m: MoveReview) => {
    const sym = NAG_TEXT[m.nag] ?? '';
    return { el: `${m.label}${sym}${m.reason ? ` — ${lcFirst(m.reason.el)}` : ''}`, en: `${m.label}${sym}${m.reason ? ` — ${lcFirst(m.reason.en)}` : ''}` };
  };
  const story = w.analysed && b.analysed ? gameStory(r, d) : null;
  if (story) {
    el.push(story.el);
    en.push(story.en);
    // further turnarounds after the turning point: how many times the position became winning again (for either side)
    const st = (x: number) => (x >= STORY.won ? 1 : x <= 100 - STORY.won ? -1 : 0);
    let more = 0;
    if (story.turn >= 0) for (let i = story.turn + 1; i < d.wins.length; i++) if (st(d.wins[i]) && st(d.wins[i]) !== st(d.wins[i - 1])) more++;
    const costly = worst && worst.ply !== story.turn && (worst.cls === 'blunder' || worst.cls === 'missed') ? worst : null;
    if (more >= 2) {
      el.push(costly ? `Στη συνέχεια η παρτίδα είχε κι άλλες ανατροπές· το πιο ακριβό λάθος: ${worstText(costly).el}.` : 'Στη συνέχεια η παρτίδα είχε κι άλλες ανατροπές.');
      en.push(costly ? `More swings followed; the costliest mistake: ${worstText(costly).en}.` : 'More swings followed.');
    } else if (costly) {
      el.push(`Το πιο ακριβό λάθος: ${worstText(costly).el}.`);
      en.push(`The costliest mistake: ${worstText(costly).en}.`);
    }
  } else if (worst) {
    // turnaround: at some point one side was winning (≥ roughly +3) and later the other
    const firstW = d.wins.findIndex((x) => x >= 75);
    const firstB = d.wins.findIndex((x) => x <= 25);
    const swing = firstW >= 0 && firstB >= 0 && (d.wins.slice(firstW).some((x) => x <= 25) || d.wins.slice(firstB).some((x) => x >= 75));
    el.push(`${swing ? 'Μεγάλη ανατροπή· η' : 'Η'} παρτίδα κρίθηκε στο ${worstText(worst).el}.`);
    en.push(`${swing ? 'A big turnaround; the' : 'The'} game turned on ${worstText(worst).en}.`);
  } else {
    el.push('Κανένα σοβαρό λάθος — μια καθαρή παρτίδα.');
    en.push('No serious mistakes — a clean game.');
  }
  const brilliant = r.moves.find((m) => m.cls === 'brilliant');
  const great = r.moves.filter((m) => m.cls === 'great').length;
  const c = (k: MoveClass) => r.white.counts[k] + r.black.counts[k];
  const tally = [
    c('blunder') ? [plural(c('blunder'), 'σοβαρό λάθος', 'σοβαρά λάθη'), plural(c('blunder'), 'blunder', 'blunders')] : null,
    c('mistake') + c('missed') ? [plural(c('mistake') + c('missed'), 'λάθος', 'λάθη'), plural(c('mistake') + c('missed'), 'mistake', 'mistakes')] : null,
    c('inaccuracy') ? [plural(c('inaccuracy'), 'ανακρίβεια', 'ανακρίβειες'), plural(c('inaccuracy'), 'inaccuracy', 'inaccuracies')] : null,
  ].filter((x): x is string[] => x !== null);
  const hl: string[] = [];
  const hlEn: string[] = [];
  if (brilliant) {
    hl.push(`Ξεχώρισε η θυσία ${brilliant.label}!!`);
    hlEn.push(`The highlight: the sacrifice ${brilliant.label}!!`);
  } else if (great) {
    hl.push(`Βρέθηκ${great === 1 ? 'ε 1 μοναδική κίνηση' : `αν ${great} μοναδικές κινήσεις`} (□)`);
    hlEn.push(`${plural(great, 'only move', 'only moves')} found (□)`);
  }
  if (tally.length) {
    hl.push(`συνολικά ${tally.map((t) => t[0]).join(', ')}`);
    hlEn.push(`${hlEn.length ? 'in total' : 'In total'} ${tally.map((t) => t[1]).join(', ')}`);
  }
  if (hl.length) {
    const s = hl.join('· ');
    el.push(`${s.charAt(0).toLocaleUpperCase()}${s.slice(1)}.`);
    en.push(`${hlEn.join('; ')}.`);
  }
  return { el: el.join(' '), en: en.join(' ') };
}

/** Mistakes for "Practise my mistakes" (?, ??, missed win with a known best move) for `side` (null: both sides). */
export function practiceItems(review: GameReview, side: 'white' | 'black' | null): MoveReview[] {
  return review.moves.filter((m) => (m.cls === 'mistake' || m.cls === 'blunder' || m.cls === 'missed') && Boolean(m.best?.uci[0]) && (side === null || m.white === (side === 'white')));
}

/**
 * Moves worth deeper inspection (pass 2): candidate ??, ?, missed wins, !!, and ! from pass 1
 * analysis, most important first (at most `max`). Returns ply (1 = 1st half-move).
 */
export function criticalPlies(inp: ReviewInput, max = 8): number[] {
  const r = reviewGame(inp);
  const rank = (m: MoveReview): number => {
    switch (m.cls) {
      case 'missed':
      case 'blunder':
      case 'mistake':
        return 1 + m.wcLoss;
      case 'brilliant':
        return 0.9;
      case 'great':
        return 0.5;
      default:
        return 0;
    }
  };
  return r.moves
    .filter((m) => rank(m) > 0)
    .sort((a, b) => rank(b) - rank(a) || a.ply - b.ply)
    .slice(0, max)
    .map((m) => m.ply);
}
