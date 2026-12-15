/**
 * "Sync Lichess / Chess.com" for the "My Games" database: shared by the database toolbar, its Library card,
 * and Settings. The server leaves 10s between syncs (`cooldownSec` / `nextAllowedAt`);
 * this only tracks the button countdown. Without a username, clicking opens Settings at "My Games".
 */
import { useEffect, useState } from 'react';
import { api, onServerEvent } from './api.ts';
import { L } from './i18n.ts';
import { reportError, useApp } from './store.ts';

export interface MyGamesStatus {
  on: boolean;
  at: number | null;
  added: number;
  total: number;
  error: string | null;
  running?: boolean;
  importingHistory?: boolean;
  cooldownSec?: number;
  nextAllowedAt?: number | null;
}

/** Setting element ID in Settings (for scrolling into view). */
export const MYGAMES_SETTING_ID = 'setting-mygames';

/** Opens Settings and scrolls to the "My Games" setting (once rendered). */
export function openMyGamesSettings(): void {
  useApp.getState().openTab({ id: 'settings', kind: 'settings', title: 'Settings' });
  let tries = 0;
  const go = () => {
    const el = document.getElementById(MYGAMES_SETTING_ID);
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    else if (++tries < 20) setTimeout(go, 100);
  };
  setTimeout(go, 50);
}

export function useMyGamesSync(enabled = true): {
  status: MyGamesStatus | null;
  busy: boolean;
  left: number;
  sync: () => void;
  syncNow: () => void;
  history: (months: number | null) => void;
  stopHistory: () => void;
} {
  const [status, setStatus] = useState<MyGamesStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    api
      .get<MyGamesStatus>('/api/mygames')
      .then(setStatus)
      .catch(() => {});
    return onServerEvent('mygamesStatus', (s: MyGamesStatus) => setStatus(s));
  }, [enabled]);
  const next = status?.nextAllowedAt ?? 0;
  const left = next > now ? Math.ceil((next - now) / 1000) : 0;
  // the countdown updates every second only while active
  useEffect(() => {
    if (!enabled || next <= Date.now()) return;
    const t = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= next) clearInterval(t);
    }, 1000);
    setNow(Date.now());
    return () => clearInterval(t);
  }, [enabled, next]);

  const syncNow = () => {
    setBusy(true);
    api
      .post<MyGamesStatus & { cooldown?: boolean }>('/api/mygames/sync', {})
      .then((s) => {
        setStatus(s);
        // new games are announced by the "mygames" event (App); here only handle "nothing new"
        if (!s.cooldown && !s.added && !s.error) useApp.getState().toast(L('Καμία νέα παρτίδα.', 'No new games.'));
        if (s.error) useApp.getState().toast(L(`Σφάλμα συγχρονισμού (${s.error}).`, `Sync error (${s.error}).`), 'error');
      })
      .catch(reportError)
      .finally(() => setBusy(false));
  };

  const sync = () => {
    if (status && !status.on) {
      openMyGamesSettings();
      return;
    }
    syncNow();
  };
  /** Starts history import for the chosen period; the server responds immediately and streams progress via mygamesStatus events. */
  const history = (months: number | null) => {
    api.post<MyGamesStatus>('/api/mygames/history', { months }).then(setStatus).catch(reportError);
  };
  /** Stops an active history import cleanly between pages. */
  const stopHistory = () => {
    api.post<MyGamesStatus>('/api/mygames/stop', {}).then(setStatus).catch(reportError);
  };
  return { status, busy: busy || Boolean(status?.running), left, sync, syncNow, history, stopHistory };
}

/** Button label: "Sync Lichess / Chess.com" or, while counting down, "45″". */
export function syncLabel(left: number, short = false): string {
  if (left > 0) return `${left}″`;
  return short ? L('Συγχρονισμός', 'Sync') : L('Συγχρονισμός Lichess / Chess.com', 'Sync Lichess / Chess.com');
}

/** Τα username του χρήστη από τη ρύθμιση «Οι παρτίδες μου» (πεζά· πολλοί λογαριασμοί ανά site χωρίζονται με κόμμα). */
export function myNames(): Set<string> {
  const g = useApp.getState().settings?.myGames;
  return new Set([g?.lichess, g?.chesscom].flatMap((s) => (s ?? '').split(',').map((u) => u.trim().toLowerCase())).filter(Boolean));
}

/** Η πλευρά του χρήστη σε μια παρτίδα, από τα ονόματα των παικτών και τα username του (null: όχι δική του). */
export function mySide(white?: string, black?: string): 'white' | 'black' | null {
  const me = myNames();
  const w = me.has((white ?? '').trim().toLowerCase());
  const b = me.has((black ?? '').trim().toLowerCase());
  return w === b ? null : w ? 'white' : 'black';
}
