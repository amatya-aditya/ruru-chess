/**
 * Saving / Ctrl+S of a moveless position: a PDF diagram on the board (`newGame(fen)`) or a position from
 * "Import pages" (`loadPgn`). The game is written to the database with [SetUp "1"] and [FEN] and read back identically.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { gameFromPgn } from '../src/server/api.ts';
import { GameDatabase } from '../src/server/db/store.ts';
import { GameController } from '../src/web/gameModel.ts';
import { START_FEN } from '../src/core/chess.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'knightbase-possave-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const FEN = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1';

/** Like POST /api/db/:id/games: written to and read back from the database. */
function saveAndRead(pgn: string) {
  const db = new GameDatabase(path.join(dir, `t${Math.random().toString(36).slice(2)}.kbdb`), { create: true });
  try {
    const [g] = gameFromPgn(pgn);
    const id = db.insertGame(g);
    return { g, stored: db.getGame(id)! };
  } finally {
    db.close();
  }
}

describe('Αποθήκευση θέσης χωρίς κινήσεις', () => {
  it('διάγραμμα στη σκακιέρα (newGame): [SetUp "1"] και [FEN] στη βάση', () => {
    const c = new GameController();
    c.newGame(FEN);
    expect(c.dirty).toBe(false);
    const pgn = c.pgn();
    expect(pgn).toContain('[SetUp "1"]');
    expect(pgn).toContain(`[FEN "${FEN}"]`);
    const { g, stored } = saveAndRead(pgn);
    expect(g.plies).toBe(0);
    expect(g.fen).toBe(FEN);
    expect(stored.fen).toBe(FEN);
    expect(stored.headers).toMatchObject({ SetUp: '1', FEN });
    expect(stored.tokens.length).toBe(0);
  });

  it('θέση από την «Εισαγωγή σελίδων» (loadPgn): κρατά τη θέση και τις ετικέτες', () => {
    const c = new GameController();
    expect(c.loadPgn(`[Event "Άσκηση 3"]\n[SetUp "1"]\n[FEN "${FEN}"]\n\n*\n`)).toBeNull();
    expect(c.node.fen).toBe(FEN);
    const { stored } = saveAndRead(c.pgn());
    expect(stored.fen).toBe(FEN);
    expect(stored.headers).toMatchObject({ Event: 'Άσκηση 3', SetUp: '1', FEN });
  });

  it('η αρχική θέση δεν παίρνει [FEN]', () => {
    const c = new GameController();
    c.newGame(START_FEN);
    expect(c.pgn()).not.toContain('[FEN');
    expect(saveAndRead(c.pgn()).stored.fen).toBeNull();
  });
});
