/** Application state: open windows (tabs), settings, databases, messages. */
import { create } from 'zustand';
import { api, onServerEvent, onServerOpen, type DbInfo, type JobInfo, type SearchCriteria, type Settings } from './api.ts';
import { L, loadLanguage } from './i18n.ts';
import { shouldOpenInNewWindow } from './uiPrefs.ts';
import type { LiveSource } from './watch/useLive.ts';

export type Tab =
  | { id: string; kind: 'library'; title: string }
  | { id: string; kind: 'settings'; title: string }
  | {
      id: string;
      kind: 'db';
      title: string;
      dbId: string;
      /** search position on open (e.g. "games" from the opening tree) */
      fen?: string;
      /** filter on open (e.g. player from Databases search) */
      filter?: SearchCriteria;
      /** opens "Search games" immediately */
      openSearch?: boolean;
    }
  | {
      id: string;
      kind: 'game';
      title: string;
      /** where the game came from (for saving / next game) */
      source?: { dbId: string; gameId: number; viewKey?: string };
      /** initial PGN or FEN */
      pgn?: string;
      fen?: string;
      mode?: 'normal' | 'training' | 'play';
      /** new game inside a database: saves directly there without prompting */
      targetDb?: string;
      /** reopen with unsaved changes (after clicking "Cancel" in the close prompt) */
      dirty?: boolean;
      /** open at this mainline ply (e.g. Tactics puzzle) */
      ply?: number;
      /** engine starts immediately */
      engine?: boolean;
      /** opens with the "PDF Book" panel ready (from "Books") */
      pdf?: boolean;
      /** opens "Setup position" immediately (e.g. fixing a diagram from a screen snip) */
      setup?: boolean;
      orientation?: 'white' | 'black';
      /** live shared analysis: new room or resume existing one */
      share?: 'new' | { server: string; id: string; token: string; name?: string };
      /** Watch Live: moves arrive live from Lichess */
      live?: LiveSource;
    }
  | {
      id: string;
      kind: 'trainer';
      title: string;
      /** repertoire database ('' = let user choose) */
      dbId: string;
      color?: 'white' | 'black';
      /** initial position (otherwise standard starting position) */
      fen?: string;
    }
  | {
      id: string;
      kind: 'tactics';
      title: string;
      /** review deck on open */
      deck?: number;
      /** blindfold solving (without board) */
      blind?: boolean;
      /** increments on each new request so an already-open tab navigates back to the deck */
      deckSeq?: number;
    }
  | { id: string; kind: 'openings'; title: string }
  | { id: string; kind: 'bots'; title: string }
  | { id: string; kind: 'books'; title: string }
  | { id: string; kind: 'friend'; title: string }
  | { id: string; kind: 'share'; title: string }
  | { id: string; kind: 'watch'; title: string }
  | { id: string; kind: 'prep'; title: string }
  | { id: string; kind: 'otb'; title: string }
  | { id: string; kind: 'notes'; title: string };

/** Training (Tactics, Endgames, Strategy): permanent tab in the main window, next to Databases. */
export const TACTICS_TAB: Tab = { id: 'tactics', kind: 'tactics', title: 'Βελτίωση' };

/** "Play vs bots": permanent tab in the main window, next to Training. */
export const BOTS_TAB: Tab = { id: 'bots', kind: 'bots', title: 'Παίξε με bots' };

/** «Ανοίγματα» (κάρτες και sunburst των ονομασμένων ανοιγμάτων ECO): μόνιμη καρτέλα, δίπλα στη Βελτίωση. */
export const OPENINGS_TAB: Tab = { id: 'openings', kind: 'openings', title: 'Εξερεύνηση ανοιγμάτων' };

/** «Βιβλία» (Μελέτη με PDF, Βιβλίο σε βάση): μόνιμη καρτέλα του κύριου παραθύρου, δίπλα στο «Παίξε με bots». */
export const BOOKS_TAB: Tab = { id: 'books', kind: 'books', title: 'Βιβλία' };

/** "Play with a friend" (via link): permanent tab in the main window, next to "Books". */
export const FRIEND_TAB: Tab = { id: 'friend', kind: 'friend', title: 'Παίξε με φίλο' };

/** "Shared analysis" (live, via link): permanent tab in the main window, next to "Play with a friend". */
export const SHARE_TAB: Tab = { id: 'share', kind: 'share', title: 'Κοινή ανάλυση' };

/** "Watch Live" (ongoing games from Lichess): permanent tab in the main window, next to "Shared analysis". */
export const WATCH_TAB: Tab = { id: 'watch', kind: 'watch', title: 'Watch Live' };

/** "Opponent Prep" (a player's games from Lichess, Chess.com, and local databases): permanent tab, next to Watch Live. */
export const PREP_TAB: Tab = { id: 'prep', kind: 'prep', title: 'Prepare for opponent' };

/** "OTB Tournaments" (OTB tournament directory & local .xlsx scouting): permanent tab, left of Releases. */
export const OTB_TAB: Tab = { id: 'otb', kind: 'otb', title: 'OTB Tournaments' };

/** "Releases / Patch Notes" (LoL-style release notes): permanent tab, next to OTB Tournaments. */
export const NOTES_TAB: Tab = { id: 'notes', kind: 'notes', title: 'Patch Notes' };

/** Οι μόνιμες καρτέλες του κύριου παραθύρου (δεν κλείνουν). */
export const FIXED_TABS = ['library', 'tactics', 'openings', 'bots', 'books', 'friend', 'share', 'watch', 'prep', 'otb', 'notes'];

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error' | 'ok';
}

/**
 * Separate window: opened via #open=<key> with a single
 * tab provided by the server. The main window keeps the Library.
 */
export const OPEN_KEY = /^#open=([\w-]+)/.exec(location.hash)?.[1] ?? null;
/** Small "Save?" prompt window for a 0.3.0 game window closed via its × button. */
export const CLOSE_KEY = /^#closeprompt=([\w-]+)/.exec(location.hash)?.[1] ?? null;

interface AppState {
  tabs: Tab[];
  active: string;
  /** game tab requested to close while dirty (save confirmation prompt) */
  closeRequest: string | null;
  settings: Settings | null;
  library: DbInfo[];
  jobs: JobInfo[];
  toasts: Toast[];
  /** select a live game from Watch Live to open directly in Shared Analysis */
  watchPickForShare: boolean;
  shareLivePick: { title: string; live: LiveSource; orientation?: 'white' | 'black' } | null;
  openTab: (tab: Tab) => void;
  closeTab: (id: string) => void;
  activate: (id: string) => void;
  updateTab: (id: string, patch: Partial<Tab>) => void;
  setWatchPickForShare: (on: boolean) => void;
  setShareLivePick: (p: { title: string; live: LiveSource; orientation?: 'white' | 'black' } | null) => void;
  refreshLibrary: () => Promise<void>;
  loadSettings: () => Promise<void>;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
  /** save ui keys (merged on server; updates arrive via the "settings" SSE event) */
  saveUi: (patch: Record<string, unknown>) => Promise<void>;
  toast: (text: string, kind?: Toast['kind']) => void;
}

let toastId = 1;
let tabSeq = 1;

export function newTabId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${tabSeq++}`;
}

export const useApp = create<AppState>((set, get) => ({
  tabs: OPEN_KEY ? [] : [{ id: 'library', kind: 'library', title: 'Βάσεις' }, TACTICS_TAB, OPENINGS_TAB, BOTS_TAB, BOOKS_TAB, FRIEND_TAB, SHARE_TAB, WATCH_TAB, PREP_TAB, OTB_TAB, NOTES_TAB],
  active: OPEN_KEY ? '' : 'library',
  closeRequest: null,
  settings: null,
  library: [],
  jobs: [],
  toasts: [],
  watchPickForShare: false,
  shareLivePick: null,
  setWatchPickForShare: (on) => set({ watchPickForShare: on }),
  setShareLivePick: (p) => set({ shareLivePick: p }),

  openTab: (tab) => {
    const existing = get().tabs.find((t) => {
      if (t.id === tab.id) return true;
      if (t.kind === 'db' && tab.kind === 'db') return t.dbId === tab.dbId;
      if (t.kind === 'settings' && tab.kind === 'settings') return true;
      if (t.kind === 'game' && tab.kind === 'game' && t.source && tab.source) {
        return t.source.dbId === tab.source.dbId && t.source.gameId === tab.source.gameId;
      }
      return false;
    });
    if (existing) {
      set({ active: existing.id });
      return;
    }
    // separate windows (separate settings for databases and games; both enabled by default)
    const ui = get().settings?.ui as Record<string, unknown> | undefined;
    if (shouldOpenInNewWindow(tab.kind, ui, Boolean(OPEN_KEY))) {
      api.post('/api/window', { origin: location.origin, tab }).catch(() => set((s) => ({ tabs: [...s.tabs, tab], active: tab.id })));
      return;
    }
    set((s) => ({ tabs: [...s.tabs, tab], active: tab.id }));
  },

  closeTab: (id) => {
    if (FIXED_TABS.includes(id) && !OPEN_KEY) return;
    set((s) => {
      const i = s.tabs.findIndex((t) => t.id === id);
      const tabs = s.tabs.filter((t) => t.id !== id);
      const active = s.active === id ? (tabs[Math.max(0, i - 1)]?.id ?? 'library') : s.active;
      return { tabs, active, closeRequest: s.closeRequest === id ? null : s.closeRequest };
    });
    // separate window with no tabs: close it
    if (OPEN_KEY && !get().tabs.length) window.close();
  },

  activate: (id) => set({ active: id }),

  updateTab: (id, patch) => set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? ({ ...t, ...patch } as Tab) : t)) })),

  refreshLibrary: async () => {
    const r = await api.get<{ databases: DbInfo[]; jobs: JobInfo[] }>('/api/library');
    set({ library: r.databases, jobs: r.jobs });
  },

  loadSettings: async () => {
    const s = await api.get<Settings>('/api/settings');
    await loadLanguage(s.language);
    set({ settings: s });
  },

  saveSettings: async (patch) => {
    const s = await api.put<Settings>('/api/settings', patch);
    await loadLanguage(s.language);
    set({ settings: s });
  },

  saveUi: async (patch) => {
    await api.put('/api/settings/ui', patch);
  },

  toast: (text, kind = 'info') => {
    const id = toastId++;
    set((s) => ({ toasts: [...s.toasts, { id, text, kind }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 8000 : 4000);
  },
}));

// job progress updates from server
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
onServerEvent('job', (job: JobInfo) => {
  useApp.setState((s) => {
    const jobs = s.jobs.filter((j) => j.id !== job.id);
    jobs.push(job);
    return { jobs };
  });
  if (job.status !== 'running') {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => void useApp.getState().refreshLibrary(), 200);
  }
});

// job started before SSE connected (e.g. import right after load): its event was missed
onServerOpen(() => void useApp.getState().refreshLibrary().catch(() => {}));

// database changes (from any window): refresh catalog and lists
let dbTimer: ReturnType<typeof setTimeout> | null = null;
onServerEvent('db', (d: { id: string }) => {
  window.dispatchEvent(new CustomEvent('knightbase:db-changed', { detail: d.id }));
  if (dbTimer) clearTimeout(dbTimer);
  dbTimer = setTimeout(() => void useApp.getState().refreshLibrary(), 300);
});

// catalog changes (e.g. My Games deleted or recreated from Settings)
onServerEvent('library', (databases: DbInfo[]) => {
  useApp.setState({ library: databases });
});

// settings: Save and "Apply" from the settings window propagate to all windows
let settingsSeq = 0;
onServerEvent('settings', (s: Settings) => {
  const seq = ++settingsSeq;
  void loadLanguage(s.language).then(() => {
    if (seq !== settingsSeq) return;
    // Avoid double re-render 500ms after local setUiLater when the server returns the exact same settings JSON
    const cur = useApp.getState().settings;
    if (cur && JSON.stringify(cur) === JSON.stringify(s)) return;
    useApp.setState({ settings: s });
  });
});

// downloaded engine (e.g. Stockfish on first launch): show notification in main window only
onServerEvent('engineDownload', (s: { status: string; name?: string; upToDate?: boolean; error?: string }) => {
  if (OPEN_KEY) return;
  if (s.status === 'done' && !s.upToDate) useApp.getState().toast(L(`Η μηχανή ${s.name ?? 'Stockfish'} είναι έτοιμη`, `Engine ${s.name ?? 'Stockfish'} is ready`), 'ok');
  else if (s.status === 'error') useApp.getState().toast(L(`Λήψη Stockfish: ${s.error}`, `Stockfish download: ${s.error}`), 'error');
});

/** Error -> user-facing message. */
export function reportError(e: unknown): void {
  useApp.getState().toast((e as Error).message ?? String(e), 'error');
}
