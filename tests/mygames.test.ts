import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Router } from '../src/server/http.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-mygames-test-'));
const docs = path.join(home, 'Documents');
fs.mkdirSync(docs, { recursive: true });

const prevEnv: Record<string, string | undefined> = {
  USERPROFILE: process.env.USERPROFILE,
  HOME: process.env.HOME,
  APPDATA: process.env.APPDATA,
  LOCALAPPDATA: process.env.LOCALAPPDATA,
  XDG_DATA_HOME: process.env.XDG_DATA_HOME,
  XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
};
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
  fs.rmSync(home, { recursive: true, force: true });
});

function mockRouter() {
  const routes = new Map<string, (req?: unknown) => unknown | Promise<unknown>>();
  const broadcasts: Array<{ event: string; data: unknown }> = [];
  const router = {
    get: (p: string, fn: (req?: unknown) => unknown) => routes.set(`GET ${p}`, fn),
    post: (p: string, fn: (req?: unknown) => unknown) => routes.set(`POST ${p}`, fn),
    broadcast: (event: string, data: unknown) => broadcasts.push({ event, data }),
  };
  return {
    router: router as unknown as Router,
    broadcasts,
    call: (key: string) => routes.get(key)?.(),
  };
}

describe('My Games: sync status lifecycle (running: false on finish)', () => {
  it('broadcasts running=true on start and running=false on success, early return, and error', async () => {
    const { Library } = await import('../src/server/library.ts');
    const { registerMyGames } = await import('../src/server/mygames.ts');
    const { APP_DIR } = await import('../src/server/paths.ts');

    const lib = new Library();
    const stateFile = path.join(APP_DIR, 'mygames-sync-test.json');
    let addedPgns: string[] = [];
    lib.addPgn = (_id, pgn) => {
      addedPgns.push(pgn);
      return 1;
    };
    // sync reads the database (URLs to skip duplicates, real game count): a stub, so this Library never holds the
    // My Games file open (Windows would then refuse to delete it in the next test, which uses a second Library)
    lib.handle = (() => ({ db: { gameUrls: () => new Set<string>(), count: () => addedPgns.length } })) as unknown as typeof lib.handle;

    // 1) Early return when myGames is not configured
    const m1 = mockRouter();
    registerMyGames(m1.router, lib, { stateFile, pollMs: 0 });
    const earlyRes = (await m1.call('POST /api/mygames/sync')) as { running: boolean; added: number; cooldownSec: number };
    expect(earlyRes.running).toBe(false);
    expect(earlyRes.added).toBe(0);
    expect(earlyRes.cooldownSec).toBe(0);
    const earlyStatuses = m1.broadcasts.filter((b) => b.event === 'mygamesStatus').map((b) => (b.data as { running: boolean }).running);
    expect(earlyStatuses.at(-1)).toBe(false);

    // 2) Successful sync: starts with running=true, finishes with running=false in finally
    lib.saveSettings({ myGames: { lichess: 'tester1' } });
    const m2 = mockRouter();
    registerMyGames(m2.router, lib, {
      stateFile,
      pollMs: 0,
      fetchLichess: async () => ({ pgn: ['1. e4 e5 1-0'], last: Date.now() }),
    });
    const okRes = (await m2.call('POST /api/mygames/sync')) as { running: boolean; added: number; total: number; error: string | null };
    expect(okRes.running).toBe(false);
    expect(okRes.added).toBe(1);
    expect(okRes.total).toBe(1);
    expect(okRes.error).toBeNull();
    expect(addedPgns).toEqual(['1. e4 e5 1-0']);
    const okStatuses = m2.broadcasts.filter((b) => b.event === 'mygamesStatus').map((b) => (b.data as { running: boolean }).running);
    expect(okStatuses).toEqual([true, false]);
    expect((m2.call('GET /api/mygames') as { running: boolean }).running).toBe(false);

    // 3) Error during fetch: still broadcasts running=false and never stays stuck
    const stateFileErr = path.join(APP_DIR, 'mygames-err-test.json');
    const m3 = mockRouter();
    registerMyGames(m3.router, lib, {
      stateFile: stateFileErr,
      pollMs: 0,
      fetchLichess: async () => {
        throw new Error('503');
      },
    });
    const errRes = (await m3.call('POST /api/mygames/sync')) as { running: boolean; error: string | null };
    expect(errRes.running).toBe(false);
    expect(errRes.error).toBeTruthy();
    const errStatuses = m3.broadcasts.filter((b) => b.event === 'mygamesStatus').map((b) => (b.data as { running: boolean }).running);
    expect(errStatuses).toEqual([true, false]);
  });
});

describe('My Games: deletion, no zombie recreation, and re-enabling', () => {
  it('remove(id, true) and remove(id, false) set myGamesDismissed, clear sync state, and prevent recreation on restart', async () => {
    const { Library } = await import('../src/server/library.ts');
    const { APP_DIR } = await import('../src/server/paths.ts');

    // Fresh library has My Games by default
    const lib1 = new Library();
    const mg1 = lib1.entries.find((e) => e.kind === 'mygames');
    expect(mg1).toBeDefined();

    // Simulate active sync state and settings
    const stateFile = path.join(APP_DIR, 'mygames.json');
    fs.writeFileSync(stateFile, JSON.stringify({ at: Date.now(), added: 2, total: 2 }));
    lib1.saveSettings({ myGames: { lichess: 'player1' } });

    // Delete with files (deleteFiles = true)
    lib1.remove(mg1!.id, true);
    expect(lib1.entries.some((e) => e.kind === 'mygames')).toBe(false);
    expect(fs.existsSync(mg1!.file)).toBe(false);
    expect(fs.existsSync(stateFile)).toBe(false);
    expect(lib1.settings.myGamesDismissed).toBe(true);
    expect(lib1.settings.myGames).toBeNull();

    // Simulated server restart: new Library must NOT auto-recreate My Games
    const lib2 = new Library();
    expect(lib2.entries.some((e) => e.kind === 'mygames')).toBe(false);
    expect(lib2.settings.myGamesDismissed).toBe(true);

    // Re-enable via ensureMyGames(): recreates cleanly and clears myGamesDismissed
    const recreated = lib2.ensureMyGames();
    expect(recreated.kind).toBe('mygames');
    expect(fs.existsSync(recreated.file)).toBe(true);
    expect(lib2.settings.myGamesDismissed).toBe(false);
    expect(lib2.entries.some((e) => e.kind === 'mygames')).toBe(true);

    // Remove from list without deleting files (deleteFiles = false)
    fs.writeFileSync(stateFile, JSON.stringify({ at: Date.now(), added: 1, total: 1 }));
    lib2.saveSettings({ myGames: { chesscom: 'player2' } });
    lib2.remove(recreated.id, false);
    expect(lib2.entries.some((e) => e.kind === 'mygames')).toBe(false);
    expect(fs.existsSync(recreated.file)).toBe(true);
    expect(fs.existsSync(stateFile)).toBe(false);
    expect(lib2.settings.myGamesDismissed).toBe(true);
    expect(lib2.settings.myGames).toBeNull();

    // Restart again: still dismissed, not recreated
    const lib3 = new Library();
    expect(lib3.entries.some((e) => e.kind === 'mygames')).toBe(false);

    // Re-enable again: restores cleanly
    const restored = lib3.ensureMyGames();
    expect(restored.kind).toBe('mygames');
    expect(lib3.settings.myGamesDismissed).toBe(false);
    const lib4 = new Library();
    expect(lib4.entries.some((e) => e.kind === 'mygames')).toBe(true);
  });
});
