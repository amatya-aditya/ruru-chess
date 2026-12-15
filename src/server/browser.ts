/**
 * KnightBase windows open in a dedicated Edge instance (separate profile at
 * %LOCALAPPDATA%\Ruru\browser, or the legacy KnightBase one if present) with a local control channel (DevTools, 127.0.0.1 only).
 * Through it, clicking × on a window with unsaved changes immediately dismisses the browser's "Leave?"
 * prompt: the window stays open and the page shows its own centered "Save?"
 * dialog. Without the channel (e.g. another browser) both prompts appear.
 */
import fs from 'node:fs';
import path from 'node:path';
import { OLD_NAME, appLocalDir, localAppDataDir } from './rename.ts';

export function browserProfileDir(): string {
  const dir = appLocalDir();
  // the legacy version's profile (SkakiBase), while not yet renamed (e.g. its windows were open)
  const old = path.join(localAppDataDir(), OLD_NAME);
  return path.join(!fs.existsSync(dir) && fs.existsSync(path.join(old, 'browser')) ? old : dir, 'browser');
}

/** Browser CLI arguments for the profile and control channel. */
export function browserArgs(): string[] {
  return [`--user-data-dir=${browserProfileDir()}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check'];
}

type Message = { id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: unknown; sessionId?: string };

let ws: WebSocket | null = null;
let connecting = false;
let nextId = 0;
const pending = new Map<number, (m: Message) => void>();
/** window key (#open=…) per page connection, and each page's connection */
const sessionKey = new Map<string, string>();
const targetSession = new Map<string, string>();
/** when the close prompt was last dismissed on each page */
const lastDismiss = new Map<string, number>();
/** when the page showed its own prompt (per window key) */
const askedAt = new Map<string, number>();
/** windows (#open=… keys) to maximize as soon as they appear on the channel */
const maximize = new Set<string>();

const keyOf = (url: string) => /#open=([\w-]+)/.exec(url)?.[1] ?? 'main';

function send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Message> {
  return new Promise((resolve) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return resolve({});
    const id = ++nextId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
}

async function attach(targetId: string, url: string): Promise<void> {
  if (targetSession.has(targetId)) return;
  targetSession.set(targetId, '');
  const r = await send('Target.attachToTarget', { targetId, flatten: true });
  const sessionId = r.result?.sessionId as string | undefined;
  if (!sessionId) {
    targetSession.delete(targetId);
    return;
  }
  targetSession.set(targetId, sessionId);
  sessionKey.set(sessionId, keyOf(url));
  await send('Page.enable', {}, sessionId);
  await maximizeIfWanted(targetId, url);
}

/** Maximizes a page's window if the server requested it when opening (once). */
async function maximizeIfWanted(targetId: string, url: string): Promise<void> {
  const key = keyOf(url);
  if (!maximize.delete(key)) return;
  const w = await send('Browser.getWindowForTarget', { targetId });
  const windowId = w.result?.windowId as number | undefined;
  if (windowId !== undefined) await send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'maximized' } });
}

/** Marks the window with this key (#open=…) to open maximized (while the control channel is active). */
export function maximizeOnOpen(key: string): void {
  maximize.add(key);
  // not forever: a window that never opened should not stay in the list
  setTimeout(() => maximize.delete(key), 60_000).unref();
}

function onMessage(m: Message): void {
  if (m.id !== undefined) {
    pending.get(m.id)?.(m);
    pending.delete(m.id);
    return;
  }
  const p = m.params ?? {};
  if (m.method === 'Target.targetCreated') {
    const info = p.targetInfo as { targetId: string; type: string; url: string };
    if (info.type === 'page') void attach(info.targetId, info.url);
  } else if (m.method === 'Target.targetInfoChanged') {
    const info = p.targetInfo as { targetId: string; url: string };
    const sid = targetSession.get(info.targetId);
    if (sid) sessionKey.set(sid, keyOf(info.url));
    // the page may first appear without its URL (#open=…): maximize as soon as we learn it
    if (sid) void maximizeIfWanted(info.targetId, info.url);
  } else if (m.method === 'Target.detachedFromTarget') {
    sessionKey.delete(String(p.sessionId));
    lastDismiss.delete(String(p.sessionId));
    for (const [t, sid] of targetSession) if (sid === p.sessionId) targetSession.delete(t);
  } else if (m.method === 'Page.javascriptDialogOpening' && p.type === 'beforeunload' && m.sessionId) {
    // Safety: if after the previous dismissal the page did not show its own prompt
    // (e.g. it froze), clicking × a second time closes the window normally.
    const now = Date.now();
    const prev = lastDismiss.get(m.sessionId);
    const asked = askedAt.get(sessionKey.get(m.sessionId) ?? 'main') ?? 0;
    const stuck = prev !== undefined && now - prev < 10_000 && asked < prev;
    lastDismiss.set(m.sessionId, now);
    void send('Page.handleJavaScriptDialog', { accept: stuck }, m.sessionId);
  }
}

/**
 * Connects to the browser control channel (if running). Retries for a few seconds because
 * after a fresh launch DevToolsActivePort is written with a slight delay (and until then
 * may still hold the port from the previous run).
 */
export function connectBrowser(tries = 50): void {
  if (ws || connecting) return;
  connecting = true;
  void (async () => {
    try {
      for (let i = 0; i < tries && !ws; i++) {
        try {
          const [port, wsPath] = fs.readFileSync(path.join(browserProfileDir(), 'DevToolsActivePort'), 'utf8').split('\n').map((s) => s.trim());
          if (port && wsPath) {
            const sock = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
            await new Promise<void>((resolve, reject) => {
              sock.onopen = () => resolve();
              sock.onerror = () => reject(new Error('devtools'));
            });
            ws = sock;
            sock.onmessage = (ev) => onMessage(JSON.parse(String(ev.data)) as Message);
            sock.onclose = () => {
              ws = null;
              sessionKey.clear();
              targetSession.clear();
              lastDismiss.clear();
            };
            await send('Target.setDiscoverTargets', { discover: true });
            const r = await send('Target.getTargets');
            for (const t of (r.result?.targetInfos ?? []) as Array<{ targetId: string; type: string; url: string; attached: boolean }>) if (t.type === 'page') await attach(t.targetId, t.url);
            break;
          }
        } catch {
          // the file or port does not exist yet (or is stale)
        }
        await new Promise((r) => setTimeout(r, 200));
      }
    } finally {
      connecting = false;
    }
  })();
}

/** Status of the control channel (for diagnostics: GET /api/browser-status). */
export function browserStatus(): { connected: boolean; pages: number } {
  return { connected: ws !== null, pages: sessionKey.size };
}

/** The page showed its own "Save?" prompt. */
export function markAsked(key: string): void {
  askedAt.set(key, Date.now());
}
