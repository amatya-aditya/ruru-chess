/**
 * "Merge games": core `mergeGames` (mainline from the 1st, variations at branch points, recursively with
 * sub-variations from subsequent games, comments / NAG / graphics without duplicates, common prefix, custom start position) and
 * `mergeStored` for POST /api/db/:id/merge (no duplicate ids, 2..50 games, new game created, originals kept).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Game, GameNode } from '../src/core/game.ts';
import { MAX_MERGE, mergeGames } from '../src/core/merge.ts';
import { parseGames, writeGame } from '../src/core/pgn.ts';
import { gameFromPgn, mergeStored } from '../src/server/api.ts';
import { GameDatabase } from '../src/server/db/store.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'knightbase-merge-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const game = (pgn: string): Game => {
  const [r] = parseGames(pgn);
  expect(r.error).toBeNull();
  return r.game;
};
/** The moves after the node, in order (1st: mainline continuation). */
const sans = (n: GameNode) => n.children.map((c) => c.san);
/** The node at the end of moves `path` (each step taking the child with that SAN). */
const at = (g: Game, ...path: string[]) => path.reduce<GameNode>((n, s) => n.children.find((c) => c.san === s)!, g.root);
const mainline = (g: Game) => g.mainline().map((n) => n.san);

describe('mergeGames', () => {
  it('η 1η δίνει την κύρια γραμμή, η 2η μπαίνει ως βαριάντα εκεί όπου αποκλίνει', () => {
    const m = mergeGames([game('1. e4 e5 2. Nf3 Nc6 *'), game('1. e4 c5 2. Nf3 d6 *')]);
    expect(mainline(m)).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    expect(sans(at(m, 'e4'))).toEqual(['e5', 'c5']);
    expect(sans(at(m, 'e4', 'c5'))).toEqual(['Nf3']);
    expect(sans(at(m, 'e4', 'c5', 'Nf3'))).toEqual(['d6']);
    expect(m.root.children).toHaveLength(1);
  });

  it('κοινό πρόθεμα: χωρίς διπλές κινήσεις, η μεγαλύτερη συνεχίζει την κύρια γραμμή', () => {
    const m = mergeGames([game('1. d4 d5 *'), game('1. d4 d5 2. c4 e6 *'), game('1. d4 d5 2. c4 *')]);
    expect(mainline(m)).toEqual(['d4', 'd5', 'c4', 'e6']);
    expect(m.allNodes()).toHaveLength(5);
    expect(m.hasVariations()).toBe(false);
  });

  it('σχόλια, NAG και γραφικά και των δύο, χωρίς διπλά· σύμβολο της ίδιας ομάδας μένει της 1ης', () => {
    const m = mergeGames([
      game('{Εισαγωγή} 1. e4 $1 {Κεντρικό πιόνι} {[%cal Gg1f3]} e5 *'),
      game('{Εισαγωγή} 1. e4 $2 $14 {Κεντρικό πιόνι} {[%cal Gg1f3,Rd2d4]} e5 $6 {Ενεργητικό} *'),
    ]);
    const e4 = at(m, 'e4');
    expect(m.root.comment).toBe('Εισαγωγή');
    expect(e4.comment).toBe('Κεντρικό πιόνι');
    expect(e4.nags).toEqual([1, 14]);
    expect(e4.shapes.map((s) => s.color + s.from + '-' + s.to)).toHaveLength(2);
    expect(at(m, 'e4', 'e5').nags).toEqual([6]);
    expect(at(m, 'e4', 'e5').comment).toBe('Ενεργητικό');
    // different comments on the same move: keep both
    const both = mergeGames([game('1. e4 {Α} *'), game('1. e4 {Β} *')]);
    expect(at(both, 'e4').comment).toBe('Α Β');
  });

  it('αναδρομικά: οι υποβαριάντες της 2ης και της 3ης μπαίνουν όλες, η 3η μέσα στις βαριάντες της 2ης', () => {
    const m = mergeGames([
      game('1. e4 e5 *'),
      game('1. d4 d5 (1... Nf6 2. c4 (2. Nf3 g6 {Ινδική}) 2... e6) 2. c4 *'),
      game('1. d4 Nf6 2. Nf3 d5 $1 3. c4 *'),
    ]);
    expect(mainline(m)).toEqual(['e4', 'e5']);
    expect(sans(m.root)).toEqual(['e4', 'd4']);
    expect(sans(at(m, 'd4'))).toEqual(['d5', 'Nf6']);
    expect(sans(at(m, 'd4', 'd5'))).toEqual(['c4']);
    expect(sans(at(m, 'd4', 'Nf6'))).toEqual(['c4', 'Nf3']);
    expect(sans(at(m, 'd4', 'Nf6', 'c4'))).toEqual(['e6']);
    expect(sans(at(m, 'd4', 'Nf6', 'Nf3'))).toEqual(['g6', 'd5']);
    expect(at(m, 'd4', 'Nf6', 'Nf3', 'g6').comment).toBe('Ινδική');
    expect(at(m, 'd4', 'Nf6', 'Nf3', 'd5').nags).toEqual([1]);
    expect(sans(at(m, 'd4', 'Nf6', 'Nf3', 'd5'))).toEqual(['c4']);
    // correct plies and FEN on new nodes
    const c4 = at(m, 'd4', 'Nf6', 'Nf3', 'd5', 'c4');
    expect(c4.ply).toBe(5);
    expect(c4.parent?.parent?.parent?.parent?.parent).toBe(m.root);
    // parses back identically from its PGN
    expect(writeGame(game(writeGame(m)))).toBe(writeGame(m));
  });

  it('οι αρχικές μένουν ανέγγιχτες· ετικέτες από την 1η και Event αν δοθεί', () => {
    const a = game('[Event "Κεφάλαιο 1α"]\n[White "Α"]\n\n1. e4 e5 *');
    const b = game('[Event "Κεφάλαιο 1β"]\n\n1. e4 c5 *');
    const before = [writeGame(a), writeGame(b)];
    const m = mergeGames([a, b], '  Κεφάλαιο 1  ');
    expect([writeGame(a), writeGame(b)]).toEqual(before);
    expect(m.headers).toMatchObject({ Event: 'Κεφάλαιο 1', White: 'Α' });
    expect(mergeGames([a, b]).headers.Event).toBe('Κεφάλαιο 1α');
  });

  it('ίδια αρχική θέση από FEN (και με άλλον αριθμό κίνησης): συγχωνεύονται', () => {
    const fen = (n: number) => `[SetUp "1"]\n[FEN "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 ${n}"]\n\n`;
    const m = mergeGames([game(`${fen(1)}1. Rd8# *`), game(`${fen(30)}30. Kf1 *`)]);
    expect(sans(m.root)).toEqual(['Rd8#', 'Kf1']);
    expect(m.headers.FEN).toBe('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
  });

  it('διαφορετική αρχική θέση: καθαρό σφάλμα με τον αριθμό της παρτίδας', () => {
    const other = game('[SetUp "1"]\n[FEN "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1"]\n\n1. Rd8# *');
    expect(() => mergeGames([game('1. e4 *'), game('1. d4 *'), other])).toThrow(/Η παρτίδα 3 ξεκινά από άλλη αρχική θέση/);
    expect(() => mergeGames([game('1. e4 *')])).toThrow(/τουλάχιστον 2/);
  });
});

describe('POST /api/db/:id/merge (mergeStored)', () => {
  const db = new GameDatabase(path.join(dir, 'merge.kbdb'), { create: true });
  afterAll(() => db.close());
  const add = (pgn: string) => db.insertGame(gameFromPgn(pgn)[0]);
  const a = add('[Event "Μέρος 1"]\n\n1. e4 e5 2. Nf3 *');
  const b = add('[Event "Μέρος 2"]\n\n1. e4 c5 (1... e6 2. d4) 2. Nf3 *');
  const c = add('[SetUp "1"]\n[FEN "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1"]\n\n1. Rd8# *');

  /** route call: HTTP error or the new game as written to the database */
  const call = (ids: unknown, event?: string) => {
    try {
      const m = mergeStored(db, ids, event);
      return { id: db.insertGame(gameFromPgn(writeGame(m))[0]), game: m };
    } catch (e) {
      return { status: (e as { status?: number }).status, message: (e as Error).message };
    }
  };

  it('η σειρά των ids αποφασίζει την κύρια γραμμή· διπλά ids μετρούν μία φορά· νέα παρτίδα, οι αρχικές μένουν', () => {
    const before = db.count();
    const r = call([b, a, b, String(a)], 'Κεφάλαιο 1');
    if (!('game' in r) || !r.game) throw new Error(JSON.stringify(r));
    expect(mainline(r.game)).toEqual(['e4', 'c5', 'Nf3']);
    expect(sans(at(r.game, 'e4'))).toEqual(['c5', 'e6', 'e5']);
    expect(db.count()).toBe(before + 1);
    const stored = db.getGame(r.id)!;
    expect(stored.headers.Event).toBe('Κεφάλαιο 1');
    expect(db.getGame(a)!.headers.Event).toBe('Μέρος 1');
    expect(db.getGame(b)!.headers.Event).toBe('Μέρος 2');
  });

  it('λιγότερες από 2 (και μετά την αφαίρεση των διπλών) ή πάνω από 50: 400', () => {
    expect(call([a])).toMatchObject({ status: 400 });
    expect(call([a, a, 'x'])).toMatchObject({ status: 400 });
    expect(call('1,2')).toMatchObject({ status: 400 });
    const many = Array.from({ length: MAX_MERGE + 1 }, (_, i) => i + 1);
    expect(call(many)).toMatchObject({ status: 400, message: expect.stringContaining(`Ως ${MAX_MERGE}`) });
    // 60 times the same game: not over limit (duplicates removed first), just one game
    expect(call(Array.from({ length: 60 }, () => a))).toMatchObject({ status: 400, message: expect.stringContaining('τουλάχιστον 2') });
  });

  it('παρτίδα που δεν υπάρχει: 404· άλλη αρχική θέση: 400 με καθαρό μήνυμα', () => {
    expect(call([a, 99999])).toMatchObject({ status: 404 });
    expect(call([a, c])).toMatchObject({ status: 400, message: expect.stringContaining('άλλη αρχική θέση') });
  });
});
