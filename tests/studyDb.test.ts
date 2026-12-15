/**
 * PDF panel "Study Database": per-PDF database (localStorage), `Event` "<PDF name> · p. N", and flows writing to
 * the database like POST /api/db/:id/games and PUT /api/db/:id/game/:gid: "Save All" (one PGN, one entry per
 * diagram in order) and "Save & New" (new entry, or updating the same entry when already loaded from there).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { gameFromPgn } from '../src/server/api.ts';
import { GameDatabase } from '../src/server/db/store.ts';
import { GameController } from '../src/web/gameModel.ts';
import { writeGame } from '../src/core/pgn.ts';
import { bookEvent, diagramsPgn, storeStudyDb, storedStudyDb, withEvent } from '../src/web/books/studyDb.ts';
import { setLanguage } from '../src/web/i18n.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'knightbase-studydb-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const newDb = () => new GameDatabase(path.join(dir, `t${Math.random().toString(36).slice(2)}.kbdb`), { create: true });

/** Mirrors POST /api/db/:id/games (insertPgn): all PGN games in a single transaction. */
function insertPgn(db: GameDatabase, pgn: string): number[] {
  const ids: number[] = [];
  db.db.exec('BEGIN');
  for (const g of gameFromPgn(pgn)) ids.push(db.insertGame(g));
  db.db.exec('COMMIT');
  return ids;
}

// two diagrams with White to move, and one where the Black king would be in check
const A = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
const B = 'r3k3/8/8/8/8/8/8/4K2R w - - 0 1';
const CHECK = '4k3/8/8/8/8/8/8/4R1K1 w - - 0 1';

describe('Βάση μελέτης: επιλογή ανά PDF', () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    } as Storage;
  });

  it('κρατιέται με κλειδί όνομα + μέγεθος', () => {
    const f = { name: 'book.pdf', size: 1234 };
    expect(storedStudyDb(f)).toBeNull();
    storeStudyDb(f, 'db7');
    expect(storedStudyDb(f)).toBe('db7');
    expect(storedStudyDb({ name: 'book.pdf', size: 99 })).toBeNull();
    storeStudyDb(f, null);
    expect(storedStudyDb(f)).toBeNull();
  });
});

describe('Βάση μελέτης: Event', () => {
  it('«<όνομα PDF> · σ. N» μόνο όταν το Event είναι κενό', () => {
    vi.stubGlobal('document', { documentElement: {} });
    setLanguage('en');
    expect(bookEvent('Endgames.PDF', 45)).toBe('Endgames · p. 45');
    expect(bookEvent('Endgames.epub', 12)).toBe('Endgames · p. 12');
    setLanguage('el');
    const ev = bookEvent('Endgames.pdf', 45);
    expect(ev).toBe('Endgames · σ. 45');
    expect(bookEvent('Endgames.EPUB', 12)).toBe('Endgames · σ. 12');
    expect(withEvent({ Event: '?', White: 'A' }, ev)).toEqual({ Event: ev, White: 'A' });
    expect(withEvent({}, ev).Event).toBe(ev);
    expect(withEvent({ Event: 'Κεφάλαιο 3' }, ev).Event).toBe('Κεφάλαιο 3');
    setLanguage('en');
    vi.unstubAllGlobals();
  });
});

describe('Αποθήκευση όλων στη βάση', () => {
  it('μία εγγραφή ανά διάγραμμα, με τη σειρά τους (Round 1…N), παίζουν Λευκά', () => {
    const { pgn, count } = diagramsPgn([A, B], 'Βιβλίο · σ. 12');
    expect(count).toBe(2);
    const db = newDb();
    try {
      const ids = insertPgn(db, pgn);
      expect(ids).toHaveLength(2);
      expect(db.count()).toBe(2);
      const [a, b] = ids.map((id) => db.getGame(id)!);
      expect(a.headers).toMatchObject({ Event: 'Βιβλίο · σ. 12', Round: '1', SetUp: '1', FEN: A });
      expect(b.headers).toMatchObject({ Round: '2', FEN: B });
      expect(a.tokens.length + b.tokens.length).toBe(0);
    } finally {
      db.close();
    }
  });

  it('θέση που δεν στέκει με τα λευκά να παίζουν: τα μαύρα· θέση που δεν διαβάζεται: παραλείπεται', () => {
    const { pgn, count } = diagramsPgn([CHECK, 'not a fen', A], 'x');
    expect(count).toBe(2);
    const games = gameFromPgn(pgn);
    expect(games.map((g) => g.fen?.split(' ')[1])).toEqual(['b', 'w']);
    expect(games.map((g) => g.headers.Round)).toEqual(['1', '2']);
  });

  it('κανένα έγκυρο διάγραμμα: τίποτα για αποθήκευση', () => {
    expect(diagramsPgn([], 'x')).toEqual({ pgn: '', count: 0 });
  });
});

describe('Αποθήκευση & Νέα', () => {
  /** mirrors the board's studySave: default Event when missing, and PGN from a copy of the game */
  const pgnOf = (c: GameController, event: string) => {
    const g = c.game.clone();
    g.headers = withEvent(g.headers, event);
    return writeGame(g);
  };

  it('νέα εγγραφή στο τέλος, και η ίδια εγγραφή όταν η παρτίδα είναι ήδη από εκεί', () => {
    const db = newDb();
    try {
      insertPgn(db, diagramsPgn([A], 'x').pgn);
      // diagram on the board and one move: new entry (the 2nd)
      const c = new GameController();
      c.newGame(B);
      expect(c.loadPgn(`[SetUp "1"]\n[FEN "${B}"]\n\n1. Rh8+ *\n`)).toBeNull();
      const [id] = insertPgn(db, pgnOf(c, 'Βιβλίο · σ. 3'));
      expect(db.count()).toBe(2);
      expect(db.getGame(id)!.headers).toMatchObject({ Event: 'Βιβλίο · σ. 3', FEN: B });
      expect(db.getGame(id)!.tokens.length).toBe(1);
      // ◀ ▶ load it back, user edits it: "Save & New" overwrites the same entry (no duplicate)
      const back = new GameController();
      expect(back.loadPgn(pgnOf(c, 'Βιβλίο · σ. 3'))).toBeNull();
      back.game.headers.Event = 'Άσκηση 2';
      db.replaceGame(id, gameFromPgn(pgnOf(back, 'Βιβλίο · σ. 3'))[0]);
      expect(db.count()).toBe(2);
      expect(db.getGame(id)!.headers.Event).toBe('Άσκηση 2');
    } finally {
      db.close();
    }
  });
});
