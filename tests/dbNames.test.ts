import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GameDatabase } from '../src/server/db/store.ts';
import { parseGame } from '../src/core/pgn.ts';
import { encodeGame } from '../src/core/codec.ts';
import { SPEED_BLITZ, SPEED_RAPID } from '../src/server/db/speed.ts';
import { todayPgnDate } from '../src/web/components/AutocompleteInput.tsx';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-names-'));
afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function openTempDb(name: string): GameDatabase {
  return new GameDatabase(path.join(dir, name), { create: true });
}

function addGame(db: GameDatabase, headers: Record<string, string>): number {
  const tags = Object.entries(headers)
    .map(([k, v]) => `[${k} "${v}"]`)
    .join('\n');
  const { game } = parseGame(`${tags}\n\n1. e4 e5 *`);
  const enc = encodeGame(game);
  return db.insertGame({ headers: game.headers, tokens: enc.tokens, comments: null, fen: null, flags: enc.flags, plies: 2 });
}

describe('GameDatabase.listNames', () => {
  it('supports prefix, multi-word, Greek accent-insensitive, exact-first, recent, and withCounts without id=0 or orphans', () => {
    const db = openTempDb('list.skdb');
    try {
      const g1 = addGame(db, {
        White: 'Carlsen, Magnus',
        Black: 'Karthik, A',
        Event: 'Athens Open',
        Site: 'Αθήνα',
        Annotator: 'Παπαδόπουλος, Νίκος',
        Date: '2025.01.10',
      });
      addGame(db, {
        White: 'Karthik',
        Black: 'Kartik',
        Event: 'Thessaloniki Cup',
        Site: 'Θεσσαλονίκη',
        Annotator: 'Coach Ruru',
        Date: '2025.02.15',
      });
      addGame(db, {
        White: '?',
        Black: 'Karthik',
        Event: '?',
        Site: 'Αθήνα',
        Annotator: '?',
        Date: '2025.03.01',
      });
      // Add then permanently delete a game to create an orphan dictionary entry (0 games)
      const orphanId = addGame(db, {
        White: 'Orphan, Player',
        Black: 'Karthik',
        Event: 'Orphan Event',
        Site: 'Orphan Site',
        Annotator: 'Orphan Annotator',
      });
      db.deleteGames([orphanId]);
      expect(g1).toBe(1);

      // Prefix match
      expect(db.listNames('players', 'Carls').map((r) => r.name)).toEqual(['Carlsen, Magnus']);

      // Multi-word without comma & single second-word match
      expect(db.listNames('players', 'Magnus Carlsen').map((r) => r.name)).toEqual(['Carlsen, Magnus']);
      expect(db.listNames('players', 'Magnus').map((r) => r.name)).toEqual(['Carlsen, Magnus']);

      // Exact match comes first
      const karthik = db.listNames('players', 'Karthik');
      expect(karthik[0]?.name).toBe('Karthik');
      expect(karthik.map((r) => r.name)).toContain('Karthik, A');

      // Greek without accents
      expect(db.listNames('sites', 'αθηνα').map((r) => r.name)).toEqual(['Αθήνα']);
      expect(db.listNames('annotators', 'παπαδο').map((r) => r.name)).toEqual(['Παπαδόπουλος, Νίκος']);

      // Recent ordering (last game had Black = Karthik and Site = Αθήνα)
      const recentPlayers = db.listNames('players', '', 10, { recent: true });
      expect(recentPlayers[0]?.name).toBe('Karthik');
      expect(recentPlayers.every((r) => r.id > 0)).toBe(true);

      const recentSites = db.listNames('sites', '', 10, { recent: true });
      expect(recentSites[0]?.name).toBe('Αθήνα');

      // withCounts: accurate counts, excludes id = 0 and orphan 0-game rows
      const playerCounts = db.listNames('players', '', 50, { withCounts: true });
      expect(playerCounts.find((r) => r.name === 'Karthik')?.games).toBe(2);
      expect(playerCounts.find((r) => r.name === 'Carlsen, Magnus')?.games).toBe(1);
      expect(playerCounts.find((r) => r.name === 'Orphan, Player')).toBeUndefined();
      expect(playerCounts.every((r) => r.id > 0 && (r.games ?? 0) > 0)).toBe(true);

      const eventCounts = db.listNames('events', '', 50, { withCounts: true });
      expect(eventCounts.map((r) => [r.name, r.games])).toEqual([
        ['Athens Open', 1],
        ['Thessaloniki Cup', 1],
      ]);

      const siteCounts = db.listNames('sites', '', 50, { withCounts: true });
      expect(siteCounts.find((r) => r.name === 'Αθήνα')?.games).toBe(2);
      expect(siteCounts.find((r) => r.name === 'Orphan Site')).toBeUndefined();

      const annCounts = db.listNames('annotators', '', 50, { withCounts: true });
      expect(annCounts.find((r) => r.name === 'Coach Ruru')?.games).toBe(1);
      expect(annCounts.find((r) => r.name === 'Orphan Annotator')).toBeUndefined();
    } finally {
      db.close();
    }
  });
});

describe('GameDatabase.renameName', () => {
  it('supports simple rename (including case-only), merge across white/black, events/sites/annotators, and invalid rejection', () => {
    const db = openTempDb('rename.skdb');
    try {
      const g1 = addGame(db, {
        White: 'Kartik',
        Black: 'Carlsen, Magnus',
        Event: 'Athens Open',
        Site: 'Athina',
        Annotator: 'ann1',
      });
      const g2 = addGame(db, {
        White: 'Carlsen, Magnus',
        Black: 'Kartik',
        Event: 'Athens Open',
        Site: 'Athina',
        Annotator: 'ann1',
      });
      const g3 = addGame(db, {
        White: 'Karthik',
        Black: 'karthik_lower',
        Event: 'Rapid Cup',
        Site: 'Athens',
        Annotator: 'Ann2',
      });

      // Reject invalid target names
      expect(() => db.renameName('players', 'Kartik', '')).toThrow();
      expect(() => db.renameName('players', 'Kartik', '   ')).toThrow();
      expect(() => db.renameName('players', 'Kartik', '?')).toThrow();
      expect(() => db.renameName('players', 'Kartik', '-')).toThrow();

      // Case-only rename (O(1) update, not merged)
      const caseRes = db.renameName('players', 'karthik_lower', 'Karthik_Lower');
      expect(caseRes).toEqual({ games: 1, merged: false, from: 'karthik_lower', to: 'Karthik_Lower' });
      expect(db.getGame(g3)!.headers.Black).toBe('Karthik_Lower');

      // Merge Kartik -> existing Karthik (updates both white and black, deletes Kartik, updates stats)
      const playersBefore = db.stats().players;
      const mergeRes = db.renameName('players', 'Kartik', 'Karthik');
      expect(mergeRes).toEqual({ games: 2, merged: true, from: 'Kartik', to: 'Karthik' });
      expect(db.getGame(g1)!.headers.White).toBe('Karthik');
      expect(db.getGame(g2)!.headers.Black).toBe('Karthik');
      expect(db.playerIdByName('Kartik')).toBeNull();
      expect(db.stats().players).toBe(playersBefore - 1);

      // Events rename -> updates eventSpeeds()
      const evRename = db.renameName('events', 'Athens Open', 'Athens Blitz Open');
      expect(evRename).toEqual({ games: 2, merged: false, from: 'Athens Open', to: 'Athens Blitz Open' });
      expect(db.getGame(g1)!.headers.Event).toBe('Athens Blitz Open');
      const blitzEventId = db.listNames('events', 'Athens Blitz Open')[0].id;
      expect(db.eventSpeeds()[blitzEventId] & SPEED_BLITZ).toBeTruthy();

      // Events merge into Rapid Cup
      const evMerge = db.renameName('events', 'Athens Blitz Open', 'Rapid Cup');
      expect(evMerge).toEqual({ games: 2, merged: true, from: 'Athens Blitz Open', to: 'Rapid Cup' });
      const rapidEventId = db.listNames('events', 'Rapid Cup')[0].id;
      expect(db.eventSpeeds()[rapidEventId] & SPEED_RAPID).toBeTruthy();
      expect(db.listNames('events', '', 50, { withCounts: true })).toEqual([{ id: rapidEventId, name: 'Rapid Cup', games: 3 }]);

      // Sites merge Athina -> Athens
      const siteMerge = db.renameName('sites', 'Athina', 'Athens');
      expect(siteMerge).toEqual({ games: 2, merged: true, from: 'Athina', to: 'Athens' });
      expect(db.getGame(g1)!.headers.Site).toBe('Athens');
      expect(db.listNames('sites', '', 50, { withCounts: true }).map((r) => [r.name, r.games])).toEqual([['Athens', 3]]);

      // Annotators simple rename + merge
      const annRename = db.renameName('annotators', 'ann1', 'Ann1');
      expect(annRename).toEqual({ games: 2, merged: false, from: 'ann1', to: 'Ann1' });
      const annMerge = db.renameName('annotators', 'Ann1', 'Ann2');
      expect(annMerge).toEqual({ games: 2, merged: true, from: 'Ann1', to: 'Ann2' });
      expect(db.getGame(g2)!.headers.Annotator).toBe('Ann2');
    } finally {
      db.close();
    }
  });
});

describe('todayPgnDate', () => {
  it('formats local calendar dates as YYYY.MM.DD with zero padding', () => {
    expect(todayPgnDate(new Date(2026, 0, 5))).toBe('2026.01.05');
    expect(todayPgnDate(new Date(2026, 11, 13))).toBe('2026.12.13');
    expect(todayPgnDate()).toMatch(/^\d{4}\.\d{2}\.\d{2}$/);
  });
});
