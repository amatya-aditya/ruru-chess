/**
 * «Συγχρονισμός Lichess / Chess.com» της βάσης «Οι παρτίδες μου»: κοινό για τη γραμμή εργαλείων της βάσης, την κάρτα της
 * στη Βιβλιοθήκη και τις Ρυθμίσεις. Ο server αφήνει 10″ ανάμεσα στους συγχρονισμούς (`cooldownSec` / `nextAllowedAt`)·
 * εδώ μόνο ο αντίστροφος μετρητής του κουμπιού. Χωρίς username το κλικ ανοίγει τις Ρυθμίσεις στο «Οι παρτίδες μου».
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
  cooldownSec?: number;
  nextAllowedAt?: number | null;
}

/** Το id της ρύθμισης στις Ρυθμίσεις (για κύλιση ως εκεί). */
export const MYGAMES_SETTING_ID = 'setting-mygames';

/** Ανοίγει τις Ρυθμίσεις και κυλά στη ρύθμιση «Οι παρτίδες μου» (μόλις φανεί). */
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

export function useMyGamesSync(): { status: MyGamesStatus | null; busy: boolean; left: number; sync: () => void; history: () => void } {
  const [status, setStatus] = useState<MyGamesStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    api
      .get<MyGamesStatus>('/api/mygames')
      .then(setStatus)
      .catch(() => {});
    return onServerEvent('mygamesStatus', (s: MyGamesStatus) => setStatus(s));
  }, []);
  const next = status?.nextAllowedAt ?? 0;
  const left = next > now ? Math.ceil((next - now) / 1000) : 0;
  // ο μετρητής ανανεώνεται κάθε δευτερόλεπτο μόνο όσο μετρά
  useEffect(() => {
    if (next <= Date.now()) return;
    const t = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= next) clearInterval(t);
    }, 1000);
    setNow(Date.now());
    return () => clearInterval(t);
  }, [next]);

  const sync = () => {
    if (status && !status.on) {
      openMyGamesSettings();
      return;
    }
    setBusy(true);
    api
      .post<MyGamesStatus & { cooldown?: boolean }>('/api/mygames/sync', {})
      .then((s) => {
        setStatus(s);
        // οι νέες τις αναγγέλλει το γεγονός «mygames» (App)· εδώ μόνο το «τίποτα νέο»
        if (!s.cooldown && !s.added && !s.error) useApp.getState().toast(L('Καμία νέα παρτίδα.', 'No new games.'));
        if (s.error) useApp.getState().toast(L(`Σφάλμα συγχρονισμού (${s.error}).`, `Sync error (${s.error}).`), 'error');
      })
      .catch(reportError)
      .finally(() => setBusy(false));
  };
  /** «Όλο το ιστορικό»: ο server απαντά αμέσως· η πρόοδος και το τέλος έρχονται με τα γεγονότα. */
  const history = () => {
    api.post<MyGamesStatus>('/api/mygames/history', {}).then(setStatus).catch(reportError);
  };
  return { status, busy: busy || Boolean(status?.running), left, sync, history };
}

/** Το κείμενο του κουμπιού: «Συγχρονισμός Lichess / Chess.com» ή, όσο μετρά, «45″». */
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
