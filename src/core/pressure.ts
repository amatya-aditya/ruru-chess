/**
 * "Plays with intent": how the engine chooses a move in "Play the position". In many endgame positions, the engine sees
 * the same evaluation (e.g. 0.00) for dozens of moves and plays whichever it finds first, even sacrificing a rook for a
 * knight. Here, among moves that do not spoil the position (within a few centipawns of the best), it picks the one that
 * makes life hardest for the opponent: for each candidate, it looks at the opponent's replies and computes the expected
 * score against a human who occasionally errs (the more bad replies and the closer their evals, the better). As long as
 * it is not worse, it avoids dead draws, avoids repeating positions, and keeps material on the board; when it is worse,
 * the saving simplification remains available (already reflected by the evaluation).
 */
import { Position } from './chess.ts';

/** Line evaluation (from White's POV) converted to a side's POV, in centipawns (mate: ±10000 minus distance). */
export function povScore(l: { cp: number | null; mate: number | null }, white: boolean): number {
  const sign = white ? 1 : -1;
  if (l.mate !== null && l.mate !== undefined && l.mate !== 0) return sign * (l.mate > 0 ? 10000 - l.mate : -10000 - l.mate);
  return sign * (l.cp ?? 0);
}

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };

/** Material count per side (pawn 1, minor piece 3, rook 5, queen 9). */
export function materialOf(fen: string): { white: number; black: number; total: number } {
  let white = 0;
  let black = 0;
  for (const ch of fen.split(' ')[0]) {
    const v = VALUE[ch.toLowerCase()];
    if (!v) continue;
    if (ch === ch.toUpperCase()) white += v;
    else black += v;
  }
  return { white, black, total: white + black };
}

/** Position key for repetition detection: placement, turn, castling, en passant (excluding move counters). */
export const repetitionKey = (fen: string): string => fen.split(' ').slice(0, 4).join(' ');

/** Dead draw: insufficient material for either side to checkmate, or stalemate. */
export function isDead(p: Position): boolean {
  return p.insufficientMaterial() || (!p.hasLegalMove() && !p.inCheck());
}

/** Does the UCI line reach a dead draw within the first `plies` half-moves? (e.g., "rook for knight and king recaptures") */
export function deadLine(fen: string, uci: string[], plies = 2): boolean {
  try {
    const p = Position.fromFen(fen);
    for (const u of uci.slice(0, plies)) {
      const m = p.parseUci(u);
      if (!m) return false;
      p.makeMove(m);
      if (isDead(p)) return true;
    }
  } catch {
    // invalid position or line: not a dead draw
  }
  return false;
}

/** A candidate engine move with everything needed for selection. */
export interface PressureCand {
  uci: string;
  /** evaluation after the move, from the engine's POV (centipawns; mate ±10000 minus distance) */
  score: number;
  /** evaluations after the examined opponent replies (engine's POV, best for opponent first) */
  replies: number[];
  /** total legal opponent replies; unexamined ones are worse for the opponent than the last examined reply */
  legal: number;
  /** whether the line (the move and best reply) ends in a dead draw */
  dead: boolean;
  /** how many times the position after the move has already occurred */
  seen: number;
  /** total material on the board after the move and best reply */
  material: number;
}

export const PRESSURE = {
  /** centipawns: max drop from the best move allowed for a candidate (short-search noise) */
  band: 35,
  /** how often a human opponent picks a suboptimal reply (centipawns: larger = more often) */
  noise: 90,
  /** scale for expected score calculation (centipawns) */
  scale: 150,
};

/** Expected score (0..1) for the engine given an evaluation from its POV. */
export function expectedScore(score: number, scale = PRESSURE.scale): number {
  return 1 / (1 + Math.exp(-Math.max(-3000, Math.min(3000, score)) / scale));
}

/**
 * How difficult the position is for the opponent after the move: the engine's expected score when the opponent chooses
 * replies like a human. The best reply has weight 1 and each worse reply has weight exp(-diff/noise), accounting for
 * both the number of bad replies and how close they appear.
 */
export function practicalValue(c: Pick<PressureCand, 'score' | 'replies' | 'legal'>, o = PRESSURE): number {
  const rs = c.replies.length ? c.replies : [c.score];
  const best = Math.min(...rs);
  const last = Math.max(...rs);
  let w = 0;
  let e = 0;
  for (const s of rs) {
    const k = Math.exp(-(s - best) / o.noise);
    w += k;
    e += k * expectedScore(s, o.scale);
  }
  // unexamined replies: at least as bad as the last examined one
  const rest = Math.max(0, c.legal - rs.length);
  if (rest > 0) {
    const k = rest * Math.exp(-(last - best) / o.noise);
    w += k;
    e += k * expectedScore(last, o.scale);
  }
  return w > 0 ? e / w : expectedScore(c.score, o.scale);
}

export interface PressureChoice {
  uci: string;
  /** examined candidates with their practical value (chosen move first) */
  ranked: Array<{ uci: string; score: number; value: number }>;
}

/**
 * Picks the purposeful move among candidates: mate -> shortest mate; otherwise, among moves within `band` of the best,
 * the one with the highest practical value. When the engine is not worse (>= -0.3) and not already clearly winning
 * (< +2.5), dead draws, repetitions, and each pawn of material leaving the board are penalized, while moves that leave
 * the opponent fewer replies gain a small bonus.
 */
export function pressurePick(cands: PressureCand[], o = PRESSURE): PressureChoice | null {
  const list = cands.filter((c) => c.uci);
  if (!list.length) return null;
  const best = Math.max(...list.map((c) => c.score));
  if (best >= 9000) {
    const c = list.find((x) => x.score === best)!;
    return { uci: c.uci, ranked: [{ uci: c.uci, score: c.score, value: 1 }] };
  }
  const band = best <= -9000 ? 2 : o.band;
  const pool = list.filter((c) => best - c.score <= band);
  // playing for a win: not worse, and not already clearly winning (otherwise just convert)
  const plays = best >= -30 && best < 250;
  const maxMat = Math.max(...pool.map((c) => c.material));
  const maxLegal = Math.max(1, ...pool.map((c) => c.legal));
  const ranked = pool
    .map((c) => {
      let v = practicalValue(c, o);
      if (plays) {
        if (c.dead) v -= 0.5;
        v -= c.seen >= 2 ? 0.5 : 0.04 * c.seen;
        v -= 0.004 * (maxMat - c.material);
        // cramping: fewer legal replies make it easier for the opponent to slip (breaks ties when everything looks equal)
        v += 0.02 * (1 - c.legal / maxLegal);
      }
      return { uci: c.uci, score: c.score, value: v };
    })
    .sort((a, b) => b.value - a.value || b.score - a.score);
  return { uci: ranked[0].uci, ranked };
}

/**
 * Does the purposeful engine accept a draw? Not while there is still play left. Yes when the position is dead, when
 * it is worse, or when after 20 moves (40 half-moves) it has neither material nor evaluation in its favor.
 */
export function pressureAcceptsDraw(botScore: number | null, plies: number, fen: string, botWhite: boolean): boolean {
  try {
    if (isDead(Position.fromFen(fen))) return true;
  } catch {
    return false;
  }
  if (botScore === null) return false;
  if (botScore < -30) return true;
  const m = materialOf(fen);
  const edge = botWhite ? m.white - m.black : m.black - m.white;
  return plies >= 40 && edge <= 0 && botScore <= 30;
}
