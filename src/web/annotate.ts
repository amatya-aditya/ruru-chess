/**
 * Σχολιασμός παρτίδας από την πλήρη ανάλυση (βλ. core/review.ts): σύμβολα !! ! ?! ? ?? στην κύρια γραμμή και [%eval]
 * σε κάθε κίνηση. Η παρτίδα μένει καθαρή: βαριάντες της μηχανής μόνο αν ζητηθούν (και τότε μόνο στα ??) ή μία-μία με
 * το «+ Βαριάντα».
 */
import { Position } from '../core/chess.ts';
import type { GameNode } from '../core/game.ts';
import type { GameEval, GameReview } from '../core/review.ts';
import type { GameController } from './gameModel.ts';

export type { GameEval };

export interface AnnotateOptions {
  /** [%eval] σε κάθε κίνηση */
  evals: boolean;
  /** βαριάντα με την καλύτερη συνέχεια στα ?? */
  variations: boolean;
}

export function evalText(e: GameEval): string {
  if (e.mate !== null) return `#${e.mate}`;
  return ((e.cp ?? 0) / 100).toFixed(2);
}

/**
 * Η καλύτερη συνέχεια (ως 8 ημικινήσεις) ως βαριάντα από τη θέση `parent`, με την αξιολόγηση στην πρώτη της κίνηση.
 * Καλείται μέσα σε `ctrl.edit`. Επιστρέφει την πρώτη κίνηση της βαριάντας (ή null).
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

/** Εφαρμόζει την ανάλυση στην κύρια γραμμή. */
export function annotateGame(ctrl: GameController, evals: Array<GameEval | null>, review: GameReview, opts: AnnotateOptions): void {
  const main: GameNode[] = [ctrl.game.root, ...ctrl.game.mainline()];
  ctrl.edit(() => {
    for (const m of review.moves) {
      const node = main[m.ply];
      if (!node) break;
      const e = evals[m.ply];
      // όχι στις θέσεις θεωρίας (δεν αναλύθηκαν) και στο ματ / πατ του τέλους
      if (opts.evals && e && !e.src?.match(/^(book|mate|stalemate)$/)) node.evalText = evalText(e);
      if (!m.nag) continue;
      node.nags = node.nags.filter((g) => g < 1 || g > 7);
      node.nags.unshift(m.nag);
      if (opts.variations && m.nag === 4 && m.best) addBestLine(ctrl, main[m.ply - 1], m.best.uci, evals[m.ply - 1]);
    }
  });
}
