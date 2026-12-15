import { describe, expect, it } from 'vitest';
import { START_FEN } from '../src/core/chess.ts';
import { GameController } from '../src/web/gameModel.ts';

describe('νέα παρτίδα και «Αποθήκευση;»', () => {
  it('η κενή νέα παρτίδα στην αρχική θέση δεν θέλει αποθήκευση', () => {
    const c = new GameController();
    c.newGame();
    expect(c.dirty).toBe(false);
    c.newGame(START_FEN);
    expect(c.dirty).toBe(false);
  });

  it('θέση από διάγραμμα του PDF, χωρίς κινήσεις: θέλει αποθήκευση', () => {
    const c = new GameController();
    c.newGame('8/1KP5/p7/8/6k1/8/5r2/2R5 b - - 0 1', true);
    expect(c.dirty).toBe(true);
    expect(c.game.root.children).toHaveLength(0);
    expect(c.game.isStandardStart).toBe(false);
    // after saving, or with a new empty game, clean again
    c.markSaved();
    expect(c.dirty).toBe(false);
    c.newGame('8/1KP5/p7/8/6k1/8/5r2/2R5 b - - 0 1', true);
    c.newGame();
    expect(c.dirty).toBe(false);
  });
});

describe('καθαρισμός χρόνων και αξιολογήσεων', () => {
  const PGN = '[Event "?"]\n\n1. e4 {[%eval 0.3] [%clk 0:05:00] καλή} e5 {[%clk 0:04:59.3]} (1... c5 {[%eval 0.4] [%clk 0:04:58]}) 2. Nf3 {[%eval 0.25]} *';
  const nodes = (c: GameController) => {
    const out: Array<{ clock: string; evalText: string; comment: string }> = [];
    const walk = (n: GameController['game']['root']) => {
      out.push({ clock: n.clock, evalText: n.evalText, comment: n.comment });
      n.children.forEach(walk);
    };
    walk(c.game.root);
    return out;
  };

  it('«Χρόνων» σβήνει μόνο τα [%clk] (και στις βαριάντες), με αναίρεση', () => {
    const c = new GameController();
    expect(c.loadPgn(PGN)).toBeNull();
    c.strip({ clocks: true });
    expect(nodes(c).every((n) => !n.clock)).toBe(true);
    expect(nodes(c).filter((n) => n.evalText).length).toBe(3);
    expect(nodes(c).some((n) => n.comment === 'καλή')).toBe(true);
    c.undo();
    expect(nodes(c).filter((n) => n.clock).length).toBe(3);
  });

  it('«Αξιολογήσεων» σβήνει μόνο τα [%eval], με αναίρεση', () => {
    const c = new GameController();
    c.loadPgn(PGN);
    c.strip({ evals: true });
    expect(nodes(c).every((n) => !n.evalText)).toBe(true);
    expect(nodes(c).filter((n) => n.clock).length).toBe(3);
    expect(c.pgn()).not.toContain('%eval');
    expect(c.pgn()).toContain('%clk');
    c.undo();
    expect(nodes(c).filter((n) => n.evalText).length).toBe(3);
  });
});
