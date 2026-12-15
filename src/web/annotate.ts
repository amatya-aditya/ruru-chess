/**
 * Annotates a game from full review analysis (see core/review.ts): !! ! ?! ? ?? symbols on the main line and [%eval]
 * on every move. The game stays clean: engine variations are added only if requested (and only on ??) or one by one
 * with "+ Variation".
 */
import { Position } from '../core/chess.ts';
import type { GameNode } from '../core/game.ts';
import type { GameEval, GameReview } from '../core/review.ts';
import type { GameController } from './gameModel.ts';

export type { GameEval };

export interface AnnotateOptions {
  /** [%eval] on every move */
  evals: boolean;
  /** !! ! ?! ? ?? symbols on analyzed moves */
  symbols: boolean;
  /** variation with the best continuation on ?? */
  variations: boolean;
}

export function evalText(e: GameEval): string {
  if (e.mate !== null) return `#${e.mate}`;
  return ((e.cp ?? 0) / 100).toFixed(2);
}

/**
 * Adds the best continuation (up to 8 plies) as a variation from `parent`, with the evaluation on its first move.
 * Must be called inside `ctrl.edit`. Returns the first move of the variation (or null).
 */
export function addBestLine(ctrl: GameController, parent: GameNode, uci: string[], evalAtParent?: GameEval | null): GameNode | null {
  const p = Position.fromFen(parent.fen);
  const existed = new Set(parent.children);
  let n: GameNode = parent;
  let first: GameNode | null = null;
  for (const u of uci.slice(0, 8)) {
    const m = p.parseUci(u);
    if (!m) break;
    n = ctrl.game.addMove(n, m, p);
    p.makeMove(m);
    first ??= n;
  }
  if (first && evalAtParent && !existed.has(first)) first.evalText = evalText(evalAtParent);
  return first;
}

/** Applies the review analysis to the main line. */
export function annotateGame(ctrl: GameController, evals: Array<GameEval | null>, review: GameReview, opts: AnnotateOptions): void {
  if (!opts.evals && !opts.symbols && !opts.variations) return;
  const main: GameNode[] = [ctrl.game.root, ...ctrl.game.mainline()];
  ctrl.edit(() => {
    for (const m of review.moves) {
      const node = main[m.ply];
      if (!node) break;
      const e = evals[m.ply];
      // skip book/theory positions (not analyzed) and terminal checkmate / stalemate
      if (opts.evals && e && !e.src?.match(/^(book|mate|stalemate)$/)) node.evalText = evalText(e);
      if (opts.symbols && m.cls !== null) {
        node.nags = node.nags.filter((g) => g < 1 || g > 7);
        if (m.nag) node.nags.unshift(m.nag);
      }
      if (opts.variations && m.nag === 4 && m.best) addBestLine(ctrl, main[m.ply - 1], m.best.uci, evals[m.ply - 1]);
    }
  });
}

/** Whether the main line currently has any analysis symbols (1..7) or [%eval] tags. */
export function hasGameAnalysis(ctrl: GameController): boolean {
  return ctrl.game.mainline().some((n) => Boolean(n.evalText) || n.nags.some((g) => g >= 1 && g <= 7));
}

/**
 * Removes analysis symbols (1..7) and [%eval] tags from the main line in a single undoable edit,
 * leaving comments, variations, and other NAGs (e.g. +=, N) intact. Returns true if anything was cleared.
 */
export function clearGameAnalysis(ctrl: GameController): boolean {
  if (ctrl.locked || !hasGameAnalysis(ctrl)) return false;
  ctrl.edit(() => {
    for (const node of ctrl.game.mainline()) {
      if (node.evalText) node.evalText = '';
      if (node.nags.some((g) => g >= 1 && g <= 7)) node.nags = node.nags.filter((g) => g < 1 || g > 7);
    }
  });
  return true;
}
