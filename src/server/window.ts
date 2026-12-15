/** App windows: Electron, or fallback to Edge / Chrome / Chromium in app mode. */
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { browserArgs, connectBrowser } from './browser.ts';
import { findChromium, openUrlCommand, spawnDetached } from './desktop.ts';

export interface AppWindowRequest {
  url: string;
  size: { w: number; h: number };
  pos?: { x: number; y: number };
  maximized: boolean;
}

/** File dialog filter in Electron format: extensions without a dot, `*` for all files. */
export interface FileFilter {
  name: string;
  extensions: string[];
}

/** Electron file dialog (open: single or multiple files; save: single file). */
export interface FileDialogRequest {
  type: 'file-dialog';
  id: string;
  mode: 'open' | 'save';
  multi: boolean;
  filters: FileFilter[];
  defaultPath: string;
}

/** Global screen snip request to Electron. */
export interface ScreenSnipRequest {
  type: 'screen-snip';
  id: string;
  lang: 'el' | 'en';
  /** Opens the small floating bar first so the user can scroll before taking a snip. */
  waitFirst?: boolean;
  /** How many snips are already in the dialog (for the x/8 counter). */
  existingCount?: number;
  /** Maximum total number of snips. */
  maxSnips?: number;
}

export interface ScreenSnipItem {
  png: string;
  width: number;
  height: number;
  dpi: number;
}

export interface ScreenSnipResult {
  cancelled?: boolean;
  error?: string;
  png?: string;
  width?: number;
  height?: number;
  dpi?: number;
  snips?: ScreenSnipItem[];
}

/** Branded Windows WPF updater splash metadata (passed from server to Electron on "Install now"). */
export interface UpdateSplashMeta {
  version: string;
  labels: {
    title: string;
    preparing: string;
    installing: string;
    finishing: string;
    launching: string;
    error: string;
    close: string;
  };
}

/**
 * Everything sent to Electron: new window, external link, update, HTML-to-PDF printing, file dialog,
 * "Show in folder", zoom, or screen snip.
 */
export type HostMessage =
  | AppWindowRequest
  | { type: 'open-link'; url: string }
  | { type: 'run-update'; url: string; args: string[]; meta?: UpdateSplashMeta }
  | { type: 'stage-update'; url: string | null; args?: string[] }
  | { type: 'print-pdf'; id: string; htmlPath: string; pdfPath: string }
  | FileDialogRequest
  | { type: 'show-item'; path: string }
  | { type: 'set-zoom'; factor: number }
  | ScreenSnipRequest;

/**
 * Host capabilities beyond windows and links, as declared on /api/window/host (`X-Ruru-Host-Caps`). An
 * older Electron (e.g. installed 3.3.0) connected to a newer server declares nothing: it ignores unknown
 * messages, so a dialog through it would wait forever. In that case, the OS dialog opens instead.
 */
export type HostCap = 'file-dialog' | 'show-item' | 'set-zoom' | 'screen-snip' | 'stage-update' | 'update-splash';
export const HOST_CAPS: readonly HostCap[] = ['file-dialog', 'show-item', 'set-zoom', 'screen-snip', 'stage-update', 'update-splash'];

type WindowDelegate = (msg: HostMessage) => boolean;
let windowDelegate: WindowDelegate | null = null;
let delegateCaps = new Set<HostCap>();

/** Pending host requests awaiting a reply on POST /api/window/host/reply (keyed by id), and which host sent them. */
const pendingHost = new Map<string, { via: WindowDelegate; resolve: (paths: string[]) => void }>();
const pendingSnips = new Map<string, { via: WindowDelegate; resolve: (res: ScreenSnipResult) => void }>();

/**
 * Registers an external window manager (e.g. Electron host) and its extra capabilities; returns a disconnect
 * function that resolves any pending replies from it to [] / cancelled (never hangs when the channel closes).
 */
export function setWindowDelegate(fn: WindowDelegate | null, caps: Iterable<HostCap> = []): () => void {
  windowDelegate = fn;
  delegateCaps = new Set(caps);
  return () => {
    if (windowDelegate === fn) {
      windowDelegate = null;
      delegateCaps = new Set();
    }
    for (const [id, p] of pendingHost) {
      if (p.via !== fn) continue;
      pendingHost.delete(id);
      p.resolve([]);
    }
    for (const [id, p] of pendingSnips) {
      if (p.via !== fn) continue;
      pendingSnips.delete(id);
      p.resolve({ cancelled: true });
    }
  };
}

/** Server was started by Electron and communicates over IPC (same version, so all messages are supported). */
const electronIpc = () => process.env.RURU_ELECTRON === '1' && process.connected && typeof process.send === 'function';

const isPaths = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string');

/**
 * File dialog via Electron: over IPC when Electron started the server, otherwise via /api/window/host (reply
 * arrives at POST /api/window/host/reply), only if the host declared support for it. null: no such host
 * (caller opens the OS dialog). Resolves to [] if the channel drops; no timeout, since the user may keep
 * the dialog open as long as needed. (printHtmlToPdf has its own timeout.)
 */
export function askHost(msg: Omit<FileDialogRequest, 'id'>): Promise<string[]> | null {
  const req: FileDialogRequest = { ...msg, id: crypto.randomUUID() };
  if (electronIpc()) {
    return new Promise((resolve) => {
      const done = (paths: string[]) => {
        process.off('message', onMsg);
        process.off('disconnect', onGone);
        resolve(paths);
      };
      const onMsg = (m: unknown) => {
        const r = m as { type?: string; id?: string; paths?: unknown } | null;
        if (r?.type === 'host-reply' && r.id === req.id) done(isPaths(r.paths) ? r.paths : []);
      };
      const onGone = () => done([]);
      process.on('message', onMsg);
      process.on('disconnect', onGone);
      process.send!(req);
    });
  }
  const via = windowDelegate;
  if (!via || !delegateCaps.has(req.type)) return null;
  let resolve!: (paths: string[]) => void;
  const answer = new Promise<string[]>((r) => (resolve = r));
  pendingHost.set(req.id, { via, resolve });
  if (via(req)) return answer;
  // host connection just closed: fall back to the OS dialog
  pendingHost.delete(req.id);
  return null;
}

/** Host reply (POST /api/window/host/reply); returns false if id is not pending or paths is not a string array. */
export function resolveHostReply(id: unknown, paths: unknown): boolean {
  const p = typeof id === 'string' ? pendingHost.get(id) : undefined;
  if (!p || !isPaths(paths)) return false;
  pendingHost.delete(id as string);
  p.resolve(paths);
  return true;
}

function parseSnipItem(v: unknown): ScreenSnipItem | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (typeof r.png === 'string' && r.png.length > 0 && Number.isFinite(Number(r.width)) && Number.isFinite(Number(r.height))) {
    const width = Math.round(Number(r.width));
    const height = Math.round(Number(r.height));
    const dpi = Number.isFinite(Number(r.dpi)) ? Math.round(Number(r.dpi)) : 180;
    if (width > 0 && height > 0) return { png: r.png, width, height, dpi };
  }
  return null;
}

function parseSnipResult(v: unknown): ScreenSnipResult | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (r.cancelled === true) return { cancelled: true };
  if (typeof r.error === 'string' && r.error) return { error: r.error };
  if (Array.isArray(r.snips)) {
    const items = r.snips.map(parseSnipItem).filter((x): x is ScreenSnipItem => x !== null);
    if (items.length > 0) return { snips: items };
    return null;
  }
  return parseSnipItem(r);
}

/**
 * Global screen snip via Electron: null if the host does not support it (e.g. plain browser or old Electron).
 */
export function askHostScreenSnip(
  lang: 'el' | 'en' = 'en',
  opts?: { waitFirst?: boolean; existingCount?: number; maxSnips?: number },
): Promise<ScreenSnipResult> | null {
  const req: ScreenSnipRequest = {
    type: 'screen-snip',
    id: crypto.randomUUID(),
    lang,
    ...(opts?.waitFirst ? { waitFirst: true } : {}),
    ...(typeof opts?.existingCount === 'number' && opts.existingCount > 0 ? { existingCount: opts.existingCount } : {}),
    ...(typeof opts?.maxSnips === 'number' && opts.maxSnips > 0 ? { maxSnips: opts.maxSnips } : {}),
  };
  if (electronIpc()) {
    return new Promise((resolve) => {
      const done = (res: ScreenSnipResult) => {
        process.off('message', onMsg);
        process.off('disconnect', onGone);
        resolve(res);
      };
      const onMsg = (m: unknown) => {
        const r = m as { type?: string; id?: string; snip?: unknown } | null;
        if (r?.type === 'host-reply' && r.id === req.id) done(parseSnipResult(r.snip) ?? { cancelled: true });
      };
      const onGone = () => done({ cancelled: true });
      process.on('message', onMsg);
      process.on('disconnect', onGone);
      process.send!(req);
    });
  }
  const via = windowDelegate;
  if (!via || !delegateCaps.has('screen-snip')) return null;
  let resolve!: (res: ScreenSnipResult) => void;
  const answer = new Promise<ScreenSnipResult>((r) => (resolve = r));
  pendingSnips.set(req.id, { via, resolve });
  if (via(req)) return answer;
  pendingSnips.delete(req.id);
  return null;
}

/** Host reply for a screen snip (POST /api/window/host/reply with `snip`). */
export function resolveHostSnipReply(id: unknown, snip: unknown): boolean {
  const p = typeof id === 'string' ? pendingSnips.get(id) : undefined;
  const parsed = parseSnipResult(snip);
  if (!p || !parsed) return false;
  pendingSnips.delete(id as string);
  p.resolve(parsed);
  return true;
}

/** "Show in folder" via Electron; false if no host supports it (falls back to the OS). */
export function showItem(p: string): boolean {
  const msg: HostMessage = { type: 'show-item', path: p };
  if (electronIpc()) {
    process.send!(msg);
    return true;
  }
  return delegateCaps.has('show-item') && Boolean(windowDelegate?.(msg));
}

/** Zoom factor from the settings percentage (`ui.uiZoom`: 80..160 -> 0.8..1.6). */
export function normalizeZoomFactor(percent: unknown): number {
  const n = Number(percent);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.round(Math.min(160, Math.max(80, n))) / 100;
}

/** Updates the zoom of all windows on the Electron host; false if unsupported. */
export function setHostZoom(factor: number): boolean {
  const clamped = Number.isFinite(factor) ? Math.round(Math.min(1.6, Math.max(0.8, factor)) * 100) / 100 : 1;
  const msg: HostMessage = { type: 'set-zoom', factor: clamped };
  if (electronIpc()) {
    process.send!(msg);
    return true;
  }
  return delegateCaps.has('set-zoom') && Boolean(windowDelegate?.(msg));
}

/** Checks whether the connected Electron host supports capability `cap`. */
export function hasHostCap(cap: HostCap): boolean {
  return electronIpc() || (windowDelegate !== null && delegateCaps.has(cap));
}

/** Opens `url` in its own chromeless window (no address bar), optionally at `pos` or maximized. */
export function openAppWindow(url: string, size: { w: number; h: number } = { w: 1500, h: 950 }, pos?: { x: number; y: number }, opts: { maximized?: boolean } = {}): void {
  const req: AppWindowRequest = { url, size, pos, maximized: Boolean(opts.maximized) };
  if (process.env.RURU_ELECTRON === '1' && process.connected && typeof process.send === 'function') {
    process.send({ type: 'open-window', ...req });
    return;
  }
  if (windowDelegate?.(req)) return;
  const exe = findChromium();
  const place = opts.maximized ? ['--start-maximized'] : [`--window-size=${size.w},${size.h}`, ...(pos ? [`--window-position=${pos.x},${pos.y}`] : [])];
  const args = [...browserArgs(), `--app=${url}`, ...place];
  if (exe) {
    spawnDetached(exe, args);
    connectBrowser();
    return;
  }
  // no Edge / Chrome / Chromium found: open in default browser
  if (process.platform === 'win32') spawnDetached('cmd', ['/c', 'start', '', url], { windowsHide: true });
  else {
    const open = openUrlCommand(url);
    if (open) spawnDetached(open.cmd, open.args);
  }
}

/**
 * Opens an already-validated external link in the user's browser. Under Electron, Electron opens it directly
 * (`shell.openExternal`): its window is in the foreground, so the browser comes to the front too. From the
 * background server process, Windows prevents the new window from taking focus and the page opened behind the app.
 */
export function openExternal(url: string): void {
  const msg: HostMessage = { type: 'open-link', url };
  if (process.env.RURU_ELECTRON === '1' && process.connected && typeof process.send === 'function') {
    process.send(msg);
    return;
  }
  if (windowDelegate?.(msg)) return;
  // Windows: rundll32 url.dll,FileProtocolHandler (explorer.exe silently truncates URLs with '&'); macOS open; Linux xdg-open.
  // Only http / https (see openUrlCommand).
  const open = openUrlCommand(url);
  if (open) spawnDetached(open.cmd, open.args);
}

/**
 * Launches a new release installer (already verified with SHA-256). Under Electron, Electron starts it and then
 * quits the app so its files can be replaced. Without Electron, it starts from here and closes what it owns.
 */
export function runInstaller(file: string, args: string[], meta?: UpdateSplashMeta): void {
  const msg: HostMessage = { type: 'run-update', url: file, args, ...(meta ? { meta } : {}) };
  if (process.env.RURU_ELECTRON === '1' && process.connected && typeof process.send === 'function') {
    process.send(msg);
    return;
  }
  if (windowDelegate?.(msg)) return;
  spawn(file, args, { detached: true, stdio: 'ignore' }).unref();
}

/**
 * Arms (or disarms when `file === null`) a verified installer to run silently when the Electron app closes.
 * Never spawns directly in plain browser mode: requires Electron IPC or a host declaring `stage-update`.
 */
export function stageInstaller(file: string | null, args: string[] = []): boolean {
  const msg: HostMessage = { type: 'stage-update', url: file, args };
  if (electronIpc()) {
    process.send!(msg);
    return true;
  }
  return delegateCaps.has('stage-update') && Boolean(windowDelegate?.(msg));
}

/**
 * Prints local HTML to PDF via a hidden Electron BrowserWindow (`javascript: false`, 100% offline).
 * Returns `false` when the server is not running inside Electron (so the caller falls back to Edge/Chrome).
 */
export function printHtmlToPdf(htmlPath: string, pdfPath: string, timeoutMs = 90_000): Promise<boolean> {
  if (!(process.env.RURU_ELECTRON === '1' && process.connected && typeof process.send === 'function')) {
    return Promise.resolve(false);
  }
  const id = crypto.randomUUID();
  return new Promise<boolean>((resolve, reject) => {
    const done = (fn: () => void) => {
      clearTimeout(timer);
      process.off('message', onMsg);
      fn();
    };
    const onMsg = (msg: unknown) => {
      const m = msg as { type?: string; id?: string; ok?: boolean; error?: string } | null;
      if (!m || m.type !== 'print-pdf-done' || m.id !== id) return;
      done(() => (m.ok ? resolve(true) : reject(new Error(m.error || 'Η μετατροπή EPUB σε PDF απέτυχε.'))));
    };
    const timer = setTimeout(() => {
      done(() => reject(new Error('Η μετατροπή του EPUB σε PDF άργησε υπερβολικά (timeout).')));
    }, timeoutMs);
    timer.unref?.();
    process.on('message', onMsg);
    process.send!({ type: 'print-pdf', id, htmlPath, pdfPath });
  });
}
