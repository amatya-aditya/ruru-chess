import { describe, expect, it } from 'vitest';
import { Position, START_FEN } from '../src/core/chess.ts';
import { moveNag, reviewGame, type GameEval } from '../src/core/review.ts';
import { annotateGame, clearGameAnalysis, hasGameAnalysis } from '../src/web/annotate.ts';
import { GameController } from '../src/web/gameModel.ts';

function buildEvalFixture(moves: string[], overrides: Record<number, Partial<GameEval>> = {}): GameEval[] {
  const p = Position.fromFen(START_FEN);
  const out: GameEval[] = [];
  for (let i = 0; i <= moves.length; i++) {
    out.push({
      ply: i,
      fen: p.fen(),
      cp: 0,
      mate: null,
      depth: 18,
      best: [],
      bestUci: moves[i] ? [moves[i]] : [],
      ...overrides[i],
    });
    if (moves[i]) p.makeMove(p.parseUci(moves[i]));
  }
  return out;
}

describe('moveNag', () => {
  it('θέλει και πιθανότητα νίκης και απώλεια cp', () => {
    expect(moveNag(0.35, 250, 30)).toBe(4);
    // large win-probability drop but small cp loss -> only ?
    expect(moveNag(0.35, 150, 30)).toBe(2);
    expect(moveNag(0.25, 120, 30)).toBe(2);
    expect(moveNag(0.25, 80, 30)).toBe(6);
    expect(moveNag(0.12, 40, 30)).toBe(0);
    expect(moveNag(0.05, 300, 30)).toBe(0);
  });

  it('χωρίς ?! στις 10 πρώτες ημικινήσεις ή με blundersOnly', () => {
    // the 1.d4 case with old contempt: +0.64 -> -0.12
    expect(moveNag(0.139, 76, 1)).toBe(0);
    expect(moveNag(0.15, 60, 10)).toBe(0);
    expect(moveNag(0.15, 60, 11)).toBe(6);
    expect(moveNag(0.15, 60, 11, true)).toBe(0);
    expect(moveNag(0.35, 250, 3)).toBe(4);
  });
});

describe('annotateGame & clearGameAnalysis', () => {
  const pgn = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
  const moves = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'];

  it('opts.symbols=false αφήνει καθαρή παρτιτούρα από σύμβολα, και όλα false δεν κάνουν dirty την παρτίδα', () => {
    const evals = buildEvalFixture(moves, {
      5: { cp: 0, bestUci: ['g7g6'] },
      6: { cp: null, mate: 1, bestUci: ['h5f7'] },
      7: { src: 'mate' },
    });
    const review = reviewGame({ startFen: START_FEN, moves, evals });

    // All false: game stays untouched and not dirty
    const clean = GameController.fromPgn(pgn).ctrl;
    annotateGame(clean, evals, review, { evals: false, symbols: false, variations: false });
    expect(clean.dirty).toBe(false);
    expect(clean.canUndo).toBe(false);
    expect(hasGameAnalysis(clean)).toBe(false);

    // symbols: false, evals: true -> writes [%eval] without adding ??
    const evalOnly = GameController.fromPgn(pgn).ctrl;
    annotateGame(evalOnly, evals, review, { evals: true, symbols: false, variations: false });
    const main = evalOnly.game.mainline();
    expect(main[5].nags).toEqual([]);
    expect(main[5].evalText).toBe('#1');
    expect(hasGameAnalysis(evalOnly)).toBe(true);
  });

  it('opts.symbols=true καθαρίζει παλιά σύμβολα 1..6 ακόμα και όταν η νέα ανάλυση δίνει nag=0', () => {
    const { ctrl } = GameController.fromPgn('1. e4?! e5 $14 2. Bc4? Nc6 3. Qh5 Nf6 4. Qxf7# 1-0');
    const evals = buildEvalFixture(moves, {
      5: { cp: 0, bestUci: ['g7g6'] },
      6: { cp: null, mate: 1, bestUci: ['h5f7'] },
      7: { src: 'mate' },
    });
    const review = reviewGame({ startFen: START_FEN, moves, evals });
    annotateGame(ctrl, evals, review, { evals: false, symbols: true, variations: false });
    const main = ctrl.game.mainline();
    // old ?! on 1. e4 and ? on 2. Bc4 are removed because new nag is 0
    expect(main[0].nags).toEqual([]);
    expect(main[2].nags).toEqual([]);
    // non-analysis NAG ($14 +=) on 1...e5 is preserved
    expect(main[1].nags).toEqual([14]);
    // new ?? on 3...Nf6 is applied
    expect(main[5].nags).toEqual([4]);
  });

  it('clearGameAnalysis αφαιρεί σύμβολα 1..7 (και $7) και [%eval] με 1 undoable edit, κρατώντας σχόλια, βαριάντες και άλλα NAGs', () => {
    const { ctrl } = GameController.fromPgn('1. e4! { [%eval 0.25] Good opening } e5 $14 (1... c5? { [%eval 0.30] }) 2. Bc4?? $146 { [%eval -3.20] } Nc6 $7 *');
    expect(hasGameAnalysis(ctrl)).toBe(true);
    const cleared = clearGameAnalysis(ctrl);
    expect(cleared).toBe(true);
    expect(hasGameAnalysis(ctrl)).toBe(false);

    const main = ctrl.game.mainline();
    expect(main[0].nags).toEqual([]);
    expect(main[0].evalText).toBe('');
    expect(main[0].comment).toBe('Good opening');
    expect(main[1].nags).toEqual([14]);
    expect(main[2].nags).toEqual([146]);
    expect(main[2].evalText).toBe('');
    expect(main[3].nags).toEqual([]);
    // sideline variation is untouched
    expect(main[0].children.length).toBe(2);
    expect(main[0].children[1].san).toBe('c5');
    expect(main[0].children[1].nags).toEqual([2]);

    // second call returns false without pushing another edit
    const dirtyBefore = ctrl.version;
    expect(clearGameAnalysis(ctrl)).toBe(false);
    expect(ctrl.version).toBe(dirtyBefore);

    // undo restores all cleared symbols (including $7) and [%eval]
    ctrl.undo();
    expect(hasGameAnalysis(ctrl)).toBe(true);
    const restored = ctrl.game.mainline();
    expect(restored[0].nags).toEqual([1]);
    expect(restored[0].evalText).toBe('0.25');
    expect(restored[2].nags).toContain(4);
    expect(restored[2].evalText).toBe('-3.20');
    expect(restored[3].nags).toEqual([7]);
  });

  it('hasGameAnalysis και clearGameAnalysis αναγνωρίζουν και καθαρίζουν μόνο $7 με Undo', () => {
    const { ctrl } = GameController.fromPgn('1. e4 e5 2. Nf3 $7 *');
    expect(hasGameAnalysis(ctrl)).toBe(true);
    expect(clearGameAnalysis(ctrl)).toBe(true);
    expect(hasGameAnalysis(ctrl)).toBe(false);
    expect(ctrl.game.mainline()[2].nags).toEqual([]);
    ctrl.undo();
    expect(hasGameAnalysis(ctrl)).toBe(true);
    expect(ctrl.game.mainline()[2].nags).toEqual([7]);
  });
});
