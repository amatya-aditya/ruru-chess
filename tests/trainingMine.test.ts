import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { START_FEN } from '../src/core/chess.ts';
import type { TrainTree } from '../src/core/training.ts';
import type { Router } from '../src/server/http.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-train-mine-'));
fs.mkdirSync(path.join(home, 'Documents'), { recursive: true });
const keys = ['USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'XDG_DATA_HOME', 'XDG_CONFIG_HOME'] as const;
const prevEnv = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
process.env.USERPROFILE = home;
process.env.HOME = home;
process.env.APPDATA = path.join(home, 'AppData', 'Roaming');
process.env.LOCALAPPDATA = path.join(home, 'AppData', 'Local');
process.env.XDG_DATA_HOME = path.join(home, '.local', 'share');
process.env.XDG_CONFIG_HOME = path.join(home, '.config');

afterAll(() => {
  for (const [k, v] of Object.entries(prevEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const pgn = (white: string, black: string, result: string, moves: string) => `[White "${white}"]\n[Black "${black}"]\n[Result "${result}"]\n\n${moves} ${result}\n`;

describe('My Games: only the games where the user played the trained colour', async () => {
  const { Library } = await import('../src/server/library.ts');
  const { registerTraining } = await import('../src/server/training.ts');
  const { gameFromPgn } = await import('../src/server/api.ts');
  const lib = new Library();
  const db = lib.ensureMyGames();
  const gdb = lib.handle(db.id).db;
  for (const g of [
    pgn('Me', 'Opp1', '1-0', '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6'),
    pgn('Me', 'Opp2', '1/2-1/2', '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6'),
    // the user is Black here: White's 1. d4 is not the user's move
    pgn('Opp3', 'me', '0-1', '1. d4 d5 2. c4 e6'),
  ])
    for (const game of gameFromPgn(g)) gdb.insertGame(game);
  lib.settings.myGames = { lichess: 'ME' };
  // release the database file so the temporary home can be removed
  afterAll(() => (lib as unknown as { closeHandle(id: string): void }).closeHandle(db.id));

  const routes = new Map<string, (req: unknown) => unknown>();
  const router = { get: (p: string, fn: (req: unknown) => unknown) => routes.set(`GET ${p}`, fn), post: (p: string, fn: (req: unknown) => unknown) => routes.set(`POST ${p}`, fn), put: () => {} };
  registerTraining(router as unknown as Router, lib);
  const tree = (color: string) => routes.get('POST /api/training/tree')!({ body: { db: db.id, fen: START_FEN, color, depth: 20 } }) as TrainTree;

  it('tree per colour (usernames without case)', () => {
    const w = tree('white');
    expect(w.mine).toBe(true);
    expect(w.games).toBe(2);
    expect(w.nodes[w.root].map((m) => m.san)).toEqual(['e4']);
    const b = tree('black');
    expect(b.games).toBe(1);
    expect(b.nodes[b.root].map((m) => m.san)).toEqual(['d4']);
  });

  it('played openings with score, per colour', () => {
    const r = routes.get('GET /api/training/openings')!({ query: new URLSearchParams({ db: db.id }) }) as Record<'white' | 'black', { variations: Array<{ name: string; games: number; win: number; draw: number }>; openings: Array<{ name: string }> }>;
    expect(r.white.variations.map((v) => [v.name, v.games, v.win, v.draw])).toEqual([
      ['Ruy Lopez: Morphy Defense', 1, 0, 1],
      ['Sicilian Defense: Najdorf Variation', 1, 1, 0],
    ]);
    expect(r.white.openings.map((o) => o.name)).toEqual(['Ruy Lopez', 'Sicilian Defense']);
    expect(r.black.variations.map((v) => [v.name, v.win])).toEqual([["Queen's Gambit Declined", 1]]);
  });

  it('other databases are not filtered', () => {
    lib.settings.myGames = null;
    expect(tree('white').mine).toBeUndefined();
    expect(tree('white').games).toBe(3);
  });
});
