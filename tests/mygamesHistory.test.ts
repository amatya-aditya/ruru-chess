import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { encodeGame } from '../src/core/codec.ts';
import { parseGame } from '../src/core/pgn.ts';
import { GameDatabase } from '../src/server/db/store.ts';
import type { Router } from '../src/server/http.ts';
import type { Library } from '../src/server/library.ts';
import { chesscomMonths, freshGames, fromLichess, gameUrl, historySinceMs, myGamesOf, registerMyGames } from '../src/server/mygames.ts';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-mg-hist-'));

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function insertPgn(db: GameDatabase, pgn: string): void {
  const { game } = parseGame(pgn);
  const enc = encodeGame(game);
  db.insertGame({ headers: game.headers, tokens: enc.tokens, comments: null, fen: null, flags: enc.flags, plies: 2 });
}

describe('My Games full history helpers', () => {
  const ARCHIVE_BASE = 'https://api.chess.com/pub/player/x/games/';

  it('filters and sorts Chess.com archive months from the month of since onward', () => {
    const archives = [`${ARCHIVE_BASE}2021/03`, `${ARCHIVE_BASE}2020/11`, `${ARCHIVE_BASE}2024/01`, 'junk'];
    expect(chesscomMonths(archives, 0)).toEqual(['2020/11', '2021/03', '2024/01']);
    expect(chesscomMonths(archives, Date.UTC(2021, 2, 15))).toEqual(['2021/03', '2024/01']);
    expect(chesscomMonths(archives, Date.UTC(2025, 0, 1))).toEqual([]);
  });

  it('extracts Link (Chess.com) before http(s) Site (Lichess) and returns null for non-URL sites', () => {
    expect(gameUrl('[Event "Live"]\n[Site "Chess.com"]\n[Link "https://www.chess.com/game/live/1"]\n\n1. e4 *')).toBe(
      'https://www.chess.com/game/live/1',
    );
    expect(gameUrl('[Site "https://lichess.org/AbCdEfGh"]\n\n1. e4 *')).toBe('https://lichess.org/AbCdEfGh');
    expect(gameUrl('[Site "Athens"]\n\n1. e4 *')).toBeNull();
  });

  it('skips games already in the database (or repeated in the same page); games without a URL always go in', () => {
    const g = (id: string) => `[Site "https://lichess.org/game/${id}"]\n\n1. e4 *`;
    const known = new Set(['https://lichess.org/game/old']);
    expect(freshGames([g('old'), g('new'), g('new'), '[Site "?"]\n\n1. d4 *'], known)).toEqual([g('new'), '[Site "?"]\n\n1. d4 *']);
    expect(known.has('https://lichess.org/game/new')).toBe(true);
  });

  it('accepts several comma-separated accounts per site, dropping invalid and duplicate names', () => {
    expect(myGamesOf({ lichess: 'Alpha, beta ,alpha,,bad name', chesscom: 'https://www.chess.com/member/Gamma' })).toEqual({ lichess: ['Alpha', 'beta'], chesscom: ['Gamma'] });
    expect(myGamesOf({ lichess: ' , ' })).toBeNull();
  });

  it('Lichess: a short page is not the end (`max` is approximate); stops only when nothing newer arrives', async () => {
    const games = Array.from({ length: 250 }, (_, i) => ({ createdAt: 1000 + i, variant: 'standard', pgn: `[Site "https://lichess.org/g${i}"]\n\n1. e4 *` }));
    const pages = [games.slice(0, 104), games.slice(104, 198), games.slice(198), []];
    const fetch = vi.fn(async () => new Response(pages.shift()!.map((g) => JSON.stringify(g)).join('\n')));
    vi.stubGlobal('fetch', fetch);
    try {
      const got: string[] = [];
      let last = 0;
      await fromLichess('x', 0, (pgn, l) => {
        got.push(...pgn);
        last = l;
      });
      expect(got).toHaveLength(250);
      expect(last).toBe(1249);
      expect(fetch).toHaveBeenCalledTimes(4);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('GameDatabase.gameUrls() collects Lichess Site URLs and Chess.com Link tags for deduplication', () => {
    const dbPath = path.join(tmpDir, 'dedupe.kbdb');
    const db = new GameDatabase(dbPath, { create: true });
    try {
      const lichessPgn = `[Event "Rated Blitz game"]
[Site "https://lichess.org/XyZ12345"]
[White "alice"]
[Black "bob"]
[Result "1-0"]

1. e4 e5 1-0`;
      const chesscomPgn = `[Event "Live Chess"]
[Site "Chess.com"]
[White "alice"]
[Black "charlie"]
[Result "0-1"]
[Link "https://www.chess.com/game/live/999888777"]

1. d4 d5 0-1`;
      const otbPgn = `[Event "Club Open"]
[Site "Athens"]
[White "alice"]
[Black "dave"]
[Result "1/2-1/2"]

1. c4 c5 1/2-1/2`;

      insertPgn(db, lichessPgn);
      insertPgn(db, chesscomPgn);
      insertPgn(db, otbPgn);

      const urls = db.gameUrls();
      expect(urls.has('https://lichess.org/XyZ12345')).toBe(true);
      expect(urls.has('https://www.chess.com/game/live/999888777')).toBe(true);
      expect(urls.has(gameUrl(lichessPgn)!)).toBe(true);
      expect(urls.has(gameUrl(chesscomPgn)!)).toBe(true);
      expect(urls.has('https://lichess.org/NotPresent')).toBe(false);
    } finally {
      db.close();
    }
  });

  it('historySinceMs calculates exact UTC month cutoffs and returns 0 for null or <= 0', () => {
    const now = Date.UTC(2026, 6, 15, 12, 0, 0); // 2026-07-15T12:00:00Z
    expect(historySinceMs(null, now)).toBe(0);
    expect(historySinceMs(0, now)).toBe(0);
    expect(historySinceMs(-3, now)).toBe(0);
    expect(historySinceMs(1, now)).toBe(Date.UTC(2026, 5, 15, 12, 0, 0));
    expect(historySinceMs(6, now)).toBe(Date.UTC(2026, 0, 15, 12, 0, 0));
    expect(historySinceMs(12, now)).toBe(Date.UTC(2025, 6, 15, 12, 0, 0));
    expect(historySinceMs(200, now)).toBe(Date.UTC(2016, 6, 15, 12, 0, 0));
  });

  it('POST /api/mygames/history accepts { months: 3 }, preserves prevLast, and POST /api/mygames/stop halts cleanly', async () => {
    const routes = new Map<string, (req?: unknown) => unknown | Promise<unknown>>();
    const broadcasts: Array<{ event: string; data: unknown }> = [];
    const router = {
      get: (p: string, fn: (req?: unknown) => unknown) => routes.set(`GET ${p}`, fn),
      post: (p: string, fn: (req?: unknown) => unknown) => routes.set(`POST ${p}`, fn),
      broadcast: (event: string, data: unknown) => broadcasts.push({ event, data }),
    } as unknown as Router;

    const stateFile = path.join(tmpDir, 'history-range-stop.json');
    const prevLast = Date.UTC(2026, 11, 1);
    fs.writeFileSync(stateFile, JSON.stringify({ lichess: { user: 'alice', last: prevLast }, total: 5 }));

    const addedBatches: string[] = [];
    const lib = {
      settings: { myGames: { lichess: 'alice' } },
      entries: [{ id: 'mg1', kind: 'mygames', name: 'My Games' }],
      addPgn: (_id: string, pgn: string) => {
        addedBatches.push(pgn);
        return 1;
      },
      handle: () => ({ db: { gameUrls: () => new Set<string>(), count: () => 5 + addedBatches.length } }),
    } as unknown as Library;

    let seenSince = -1;
    let pagesFetched = 0;
    let releasePage1!: () => void;
    let page1Done!: () => void;
    const waitPage1Done = new Promise<void>((res) => (page1Done = res));
    const waitGate = new Promise<void>((res) => (releasePage1 = res));

    registerMyGames(router, lib, {
      stateFile,
      pollMs: 0,
      fetchLichessPages: async (_user, since, page, shouldStop) => {
        seenSince = since;
        pagesFetched++;
        page(['[Site "https://lichess.org/Page1AAA"]\n\n1. e4 e5 1-0'], since + 10_000);
        page1Done();
        await waitGate;
        if (shouldStop()) return;
        pagesFetched++;
        page(['[Site "https://lichess.org/Page2BBB"]\n\n1. d4 d5 0-1'], since + 20_000);
      },
    });

    const before = Date.now();
    const startRes = (await routes.get('POST /api/mygames/history')!({ body: { months: 3 } })) as { running: boolean; importingHistory: boolean };
    expect(startRes.running).toBe(true);
    expect(startRes.importingHistory).toBe(true);

    // Wait until page 1 is recorded, then request Stop before page 2
    await waitPage1Done;
    const expectedSince = historySinceMs(3, before);
    expect(Math.abs(seenSince - expectedSince)).toBeLessThan(5_000);

    await routes.get('POST /api/mygames/stop')!({ body: {} });
    releasePage1();

    // Wait for background sync to settle cleanly
    for (let i = 0; i < 40; i++) {
      const st = routes.get('GET /api/mygames')!() as { running: boolean };
      if (!st.running) break;
      await new Promise((res) => setTimeout(res, 10));
    }

    const finalStatus = routes.get('GET /api/mygames')!() as { running: boolean; importingHistory: boolean; added: number; total: number };
    expect(finalStatus.running).toBe(false);
    expect(finalStatus.importingHistory).toBe(false);
    expect(pagesFetched).toBe(1);
    expect(addedBatches).toHaveLength(1);
    expect(finalStatus.added).toBe(1);
    expect(finalStatus.total).toBe(6);

    const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as {
      lichess?: unknown;
      accounts: Record<string, { last: number; history?: boolean; prevLast?: number }>;
    };
    expect(saved.lichess).toBeUndefined();
    expect(saved.accounts['lichess:alice'].last).toBe(prevLast);
    expect(saved.accounts['lichess:alice'].history).toBeUndefined();
    expect(saved.accounts['lichess:alice'].prevLast).toBeUndefined();
    expect(broadcasts.some((b) => b.event === 'mygamesStatus' && (b.data as { running: boolean }).running === false)).toBe(true);
  });
});
