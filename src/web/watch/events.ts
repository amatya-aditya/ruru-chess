/**
 * Watch Live (phase 3): red dot on the tab when a major event (Lichess broadcast with
 * tier 5, e.g. Candidates, Grand Chess Tour) is currently live and unseen by the user. Checks every 5 min, only
 * while the window is visible and Watch Live is enabled in settings (the server caches the list for 1 min).
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import { api } from '../api.ts';
import { useApp } from '../store.ts';

export interface BigEvent {
  id: string;
  name: string;
}

const SEEN_KEY = 'knightbase.watch.seenEvents';
/** "top" Lichess broadcasts */
const BIG_TIER = 5;
const EVERY = 5 * 60_000;

function readSeen(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-50) : [];
  } catch {
    return [];
  }
}

export const useBigEvents = create<{ live: BigEvent[]; seen: string[] }>(() => ({ live: [], seen: readSeen() }));

/** Major events currently in progress and unseen by the user (for the red dot). */
export const unseenEvents = (s: { live: BigEvent[]; seen: string[] }) => s.live.filter((e) => !s.seen.includes(e.id));

/** The user opened Watch Live: current events count as "seen". */
export function markEventsSeen(): void {
  const { live, seen } = useBigEvents.getState();
  if (live.every((e) => seen.includes(e.id))) return;
  const next = [...new Set([...seen, ...live.map((e) => e.id)])].slice(-50);
  useBigEvents.setState({ seen: next });
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(next));
  } catch {
    /* not persisted: will reappear on next launch */
  }
}

interface Tour {
  tour: { id: string; name: string; tier: number };
  round: { ongoing: boolean } | null;
}

/** Once in App (only in the main window where the tab lives): check for major events. */
export function useBigEventsPoll(main: boolean): void {
  const enabled = useApp((s) => main && s.settings !== null && s.settings.watchLive !== false);
  useEffect(() => {
    if (!enabled) {
      useBigEvents.setState({ live: [] });
      return;
    }
    let last = 0;
    let stop = false;
    const poll = () => {
      if (stop || document.hidden || Date.now() - last < EVERY - 5000) return;
      last = Date.now();
      api
        .get<{ active: Tour[] }>('/api/watch/broadcasts')
        .then((r) => {
          if (stop) return;
          const live = r.active.filter((t) => t.tour.tier >= BIG_TIER && t.round?.ongoing).map((t) => ({ id: t.tour.id, name: t.tour.name }));
          useBigEvents.setState({ live });
        })
        .catch(() => {});
    };
    poll();
    const t = setInterval(poll, 30_000);
    document.addEventListener('visibilitychange', poll);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [enabled]);
}
