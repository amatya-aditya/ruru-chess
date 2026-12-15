/** Watch Live: the user's Lichess account (the token stays on the server; here only existence and username). */
import { create } from 'zustand';
import { api, onServerEvent } from '../api.ts';
import { reportError, useApp } from '../store.ts';
import { L } from '../i18n.ts';

interface LichessAccount {
  loaded: boolean;
  enabled: boolean;
  connected: boolean;
  username: string | null;
  /** when the token expires (ms; null: unknown) */
  expires?: number | null;
  /** waiting for authorization on the Lichess page */
  waiting: boolean;
}

export const useLichess = create<LichessAccount>(() => ({ loaded: false, enabled: true, connected: false, username: null, waiting: false }));

let started = false;
/** Load once, then receive server updates ("lichess" event, e.g. when browser login completes). */
export function loadLichess(): void {
  if (started) return;
  started = true;
  api
    .get<Omit<LichessAccount, 'loaded' | 'waiting'>>('/api/watch/account')
    .then((a) => useLichess.setState({ ...a, loaded: true }))
    .catch(() => (started = false));
  onServerEvent('lichess', (a: Omit<LichessAccount, 'loaded' | 'waiting'>) => {
    const was = useLichess.getState().connected;
    useLichess.setState({ ...a, loaded: true, waiting: false });
    if (a.connected && !was) useApp.getState().toast(L(`Συνδέθηκες με το Lichess ως ${a.username}.`, `Connected to Lichess as ${a.username}.`), 'ok');
  });
}

/** Opens the Lichess authorization page in the user's browser (OAuth, read-only). */
export function lichessLogin(): void {
  loadLichess();
  useLichess.setState({ waiting: true });
  api.post('/api/watch/login', {}).catch((e) => {
    useLichess.setState({ waiting: false });
    reportError(e);
  });
}

export function lichessLogout(): void {
  api
    .post<Omit<LichessAccount, 'loaded' | 'waiting'>>('/api/watch/logout', {})
    .then((a) => useLichess.setState({ ...a, loaded: true }))
    .catch(reportError);
}
