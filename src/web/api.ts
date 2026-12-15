import type { AppLang } from '../core/lang.ts';

/** Client communication with the local Ruru server. */

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string })?.error ?? `Σφάλμα ${res.status}`);
  return data as T;
}

export const api = {
  get: <T>(url: string) => call<T>('GET', url),
  post: <T>(url: string, body: unknown = {}) => call<T>('POST', url, body),
  put: <T>(url: string, body: unknown = {}) => call<T>('PUT', url, body),
  del: <T>(url: string) => call<T>('DELETE', url),
};

// ---------------------------------------------------------------------------
// Server events (WebSocket; not SSE: see `upgrade` in server/http.ts)

type Listener = (data: any) => void;
const listeners = new Map<string, Set<Listener>>();
let source: WebSocket | null = null;
/** Unique ID for this window (the server detects when it closes, e.g. Settings). */
export const WINDOW_ID = Math.random().toString(36).slice(2, 10);

/** Server version when connected: if it differs after reconnecting (update), reload the page. */
let serverVersion: string | null = null;

function ensureSource(): void {
  if (!source) connect();
}

function connect(): void {
  const ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/events?win=${WINDOW_ID}`);
  source = ws;
  ws.addEventListener('open', () => {
    for (const l of openListeners) l();
    void fetch('/api/version')
      .then((r) => r.json() as Promise<{ version?: string }>)
      .then((v) => {
        if (serverVersion && v.version && v.version !== serverVersion) location.reload();
        serverVersion = v.version ?? serverVersion;
      })
      .catch(() => {});
  });
  ws.addEventListener('message', (ev) => {
    const { type, data } = JSON.parse((ev as MessageEvent).data as string) as { type: string; data: unknown };
    for (const l of listeners.get(type) ?? []) l(data);
  });
  // reconnect after 2s (e.g. server restart), matching SSE's built-in behavior
  ws.addEventListener('close', () => setTimeout(connect, 2000));
}

const openListeners = new Set<() => void>();
/** Fires whenever the SSE connection opens (or reopens): anything sent prior to this was missed. */
export function onServerOpen(fn: () => void): () => void {
  openListeners.add(fn);
  ensureSource();
  return () => openListeners.delete(fn);
}

export function onServerEvent(type: string, fn: Listener): () => void {
  let set = listeners.get(type);
  if (!set) listeners.set(type, (set = new Set()));
  set.add(fn);
  ensureSource();
  return () => set!.delete(fn);
}

// ---------------------------------------------------------------------------
// Response types

export interface DbInfo {
  id: string;
  name: string;
  file: string;
  kind: 'user' | 'clipboard' | 'mygames' | 'imported';
  source?: { path: string; size: number; mtime: number; kind: string };
  games: number;
  size: number;
  busy: JobInfo | null;
  indexStale: boolean;
  /** file format: 1 = up to 2.2.0 (convertible via button), 2 = tag dictionary, 0 = unknown */
  format?: number;
  created: number;
  lastOpened?: number;
  /** from "Book to Database" */
  origin?: 'book';
}

export interface JobInfo {
  id: string;
  dbId: string;
  kind: 'import' | 'index' | 'edit' | 'convert';
  title: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
  error?: string;
  progress: { phase: string; games: number; bytes: number; totalBytes: number; errors: number; skipped: number; message?: string; existing?: { done: number; total: number } };
}

export interface GameRow {
  id: number;
  white: string;
  black: string;
  welo: number;
  belo: number;
  event: string;
  site: string;
  date: number;
  round: string;
  result: number;
  eco: string;
  plies: number;
  annotator: string;
  flags: number;
}

export interface SearchCriteria {
  white?: string;
  black?: string;
  player?: string;
  ignoreColors?: boolean;
  event?: string;
  site?: string;
  annotator?: string;
  yearFrom?: number;
  yearTo?: number;
  eloFrom?: number;
  eloTo?: number;
  eloBoth?: boolean;
  ecoFrom?: string;
  ecoTo?: string;
  results?: number[];
  minPlies?: number;
  maxPlies?: number;
  annotated?: boolean;
  deleted?: boolean;
  ids?: number[];
  commentText?: string;
  /** medals (bitmask): any match suffices */
  medals?: number;
  /** material balance at some point in the game, e.g. "KRP-KR" */
  material?: string;
  materialAnyColor?: boolean;
  /** piece maneuver, e.g. "Nd2 Nf1 Ng3" */
  maneuver?: string;
  maneuverSide?: number;
  /** pawn structure at some point in the game, from FEN */
  pawns?: string;
  /** exact (default) · white · black · files */
  pawnsMode?: 'exact' | 'white' | 'black' | 'files';
  /** time control (bitmask): classical 1, rapid 2, blitz 4, correspondence 8; any match suffices */
  speeds?: number;
}

export interface ViewSpec {
  filter?: SearchCriteria;
  fen?: string;
  sort?: { col: string; desc: boolean };
  /** position beyond index depth: scan all games */
  deep?: boolean;
}

export interface TreeMoveInfo {
  san: string;
  uci: string;
  games: number;
  w: number;
  d: number;
  l: number;
  score: number;
  elo: number;
  perf: number;
  year: number;
}

export interface EngineConfig {
  id: string;
  name: string;
  path: string;
  options: Record<string, string | number | boolean>;
  args?: string[];
  /** "human-like" engine (Maia): not for analysis */
  human?: { elo: number };
  /** Leela (Lc0) */
  leela?: boolean;
  /** Stockfish build (e.g. "BMI2 / AVX2") */
  build?: string;
}

export interface PvLine {
  multipv: number;
  depth: number;
  seldepth: number;
  cp: number | null;
  mate: number | null;
  bound: string;
  nodes: number;
  nps: number;
  time: number;
  uci: string[];
  san: string[];
}

export interface AnalysisEvent {
  session: string;
  engine: string;
  fen: string;
  lines: PvLine[];
  depth: number;
  nodes: number;
  nps: number;
  hashfull: number;
  done: boolean;
}

export interface Settings {
  language: AppLang;
  databasesDir: string;
  engines: EngineConfig[];
  defaultEngine: string | null;
  boardTheme: string;
  pieceSet: string;
  showCoordinates: boolean;
  animationMs: number;
  onlineLookups: boolean;
  /** Watch Live and friend status from Lichess */
  watchLive?: boolean;
  /** "My Games" automatic sync from Lichess / Chess.com (null: disabled) */
  myGames?: { lichess?: string; chesscom?: string; every?: number } | null;
  /** user removed/deleted the "My Games" database (do not auto-recreate on startup) */
  myGamesDismissed?: boolean;
  /** check for a new version on startup (default: yes) */
  updateCheck?: boolean;
  /** new version downloads automatically in the background; installation always requires one click (default: yes) */
  autoUpdate?: boolean;
  bookPath?: string;
  /** player-name dictionary of the PDF "Header" */
  namesPath?: string;
  ui?: Record<string, unknown>;
}

/** `/api/version`: project version and links (null if not set in package.json). */
export interface AppInfo {
  name: string;
  version: string;
  node: string;
  links: { site: string | null; support: string | null; repo: string | null; releases: string | null; youtube?: string | null };
}

export interface UpdateInfo {
  current: string;
  latest: string | null;
  newer: boolean;
  url: string | null;
  checkedAt: number;
  /** installer for the new version ("Update" button) */
  setup?: { url: string; bytes: number; sha256: string } | null;
  /** portable zip */
  portable?: string | null;
  installed?: boolean;
}

/** Opens the Windows file dialog. */
export async function pickFiles(kind: 'open' | 'save' | 'savebook' | 'savedb' | 'exe' | 'book' | 'text', opts: { initialDir?: string; name?: string } = {}): Promise<string[]> {
  const r = await api.post<{ paths: string[] }>(`/api/dialog/${kind}`, opts);
  return r.paths;
}
