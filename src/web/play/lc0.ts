/** Server-side Lc0 (Leela and Maia): status, download, cancel, and removal, shared across all windows. */
import { useEffect, useState } from 'react';
import { api, onServerEvent } from '../api.ts';
import { reportError, useApp } from '../store.ts';

export interface Lc0Status {
  state: { status: 'downloading' | 'installing' | 'done' | 'error' | 'cancelled'; step: 'lc0' | 'leela' | 'maia' | 'check' | 'register'; got: number; total: number; error?: string } | null;
  version: string;
  /** Leela network name */
  net: string;
  /** approximate download size in bytes (on Linux / macOS only the network and weights) */
  bytes: number;
  /** Windows: Lc0 download; Linux / macOS: system lc0, or "missing" when not installed */
  mode: 'download' | 'system' | 'missing';
  /** path to the system lc0 */
  system: string | null;
  /** server operating system (process.platform) */
  os: string;
  /** Leela engine id (if installed) */
  leela: string | null;
  /** Maia engines */
  maia: Array<{ id: string; elo: number }>;
  dir: string;
}

let cache: Lc0Status | null = null;
const subs = new Set<(s: Lc0Status) => void>();
let started = false;

function publish(s: Lc0Status): void {
  cache = s;
  for (const f of subs) f(s);
}

function ensure(): void {
  if (started) return;
  started = true;
  api
    .get<Lc0Status>('/api/lc0')
    .then(publish)
    .catch(() => {});
  onServerEvent('lc0', (s: Lc0Status) => {
    publish(s);
    // new engines added to settings
    if (s.state?.status === 'done') void useApp.getState().loadSettings().catch(() => {});
  });
}

/** Lc0 status (null until the server responds). */
export function useLc0(): Lc0Status | null {
  const [s, setS] = useState<Lc0Status | null>(cache);
  useEffect(() => {
    ensure();
    subs.add(setS);
    if (cache) setS(cache);
    return () => {
      subs.delete(setS);
    };
  }, []);
  return s;
}

export const installLc0 = () => {
  api
    .post<Lc0Status>('/api/lc0/install', {})
    .then(publish)
    .catch(reportError);
};

/** Recheck (e.g. after the user installed lc0 on Linux / macOS). */
export const refreshLc0 = () => {
  api
    .get<Lc0Status>('/api/lc0')
    .then(publish)
    .catch(reportError);
};

export const cancelLc0 = () => {
  api.post('/api/lc0/cancel', {}).catch(reportError);
};

export const removeLc0 = () => {
  api
    .del<Lc0Status>('/api/lc0')
    .then((s) => {
      publish(s);
      void useApp.getState().loadSettings().catch(() => {});
    })
    .catch(reportError);
};
