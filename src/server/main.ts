/**
 * Ruru - server. Start: `npm start` (or `node src/server/main.ts --open`).
 * Listens on localhost only (127.0.0.1) and serves the UI from dist/web.
 */
// first: rename SkakiBase → Ruru folders before paths.ts resolves directories
import './boot.ts';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Router } from './http.ts';
import { logError } from './errlog.ts';
import { HttpError, Library } from './library.ts';
import { AnalysisManager, engineLoad, probeEngine } from './analysis.ts';
import { registerApi } from './api.ts';
import { registerTraining } from './training.ts';
import { registerDownloads } from './downloads.ts';
import { registerLc0 } from './lc0.ts';
import { registerBooks } from './books/import.ts';
import { registerScanPack } from './books/scanpack.ts';
import { VERSION, newer, registerAbout } from './about.ts';
import { registerWatch } from './watch.ts';
import { registerMyGames } from './mygames.ts';
import { registerPrep } from './prep.ts';
import { registerOtb } from './otb.ts';
import { registerTactics } from './tactics/index.ts';
import { registerSounds } from './sounds.ts';
import { connectBrowser, maximizeOnOpen } from './browser.ts';
import { discoverEngines } from './engine.ts';
import { openAppWindow } from './window.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = new Set(process.argv.slice(2));
const PORT = Number(process.env.KNIGHTBASE_PORT ?? 4747);

// an error in a timer or callback (outside requests) must not crash the entire app
// (and to errors.log)
process.on('uncaughtException', (err) => logError(err));
process.on('unhandledRejection', (err) => logError(err));

const lib = new Library();
const analysis = new AnalysisManager(() => lib.settings.engines);
const router = new Router();
const webDir = path.join(ROOT, 'dist', 'web');
if (fs.existsSync(path.join(webDir, 'index.html'))) router.staticDir = webDir;

lib.onJob = (job) => router.broadcast('job', lib.publicJob(job));
analysis.onUpdate = (session, u) => router.broadcast('analysis', { session, ...u });
analysis.onJob = (job, updated) => router.broadcast('gameAnalysis', { id: job.id, status: job.status, done: job.done, total: job.total, pass: job.pass, error: job.error, updated });

let syncStagedUpdate: (() => void) | null = null;
registerApi(router, lib, analysis, { onSettingsSaved: () => syncStagedUpdate?.() });
registerTraining(router, lib);
registerDownloads(router, lib);
registerLc0(router, lib, analysis);
registerBooks(router, lib);
registerScanPack(router);
const about = registerAbout(
  router,
  () => [...lib.jobs.values()].some((j) => j.status === 'running'),
  () => lib.settings.updateCheck !== false && lib.settings.autoUpdate !== false,
  () => lib.settings.language,
);
syncStagedUpdate = about.syncStagedUpdate;
registerWatch(router, lib);
registerMyGames(router, lib);
registerPrep(router, lib);
registerOtb(router);
registerSounds(router);
// new main window (when the app is launched again while already running)
let appUrl = `http://127.0.0.1:${PORT}`;
router.post('/api/window/main', () => {
  openWindow(appUrl);
  return { ok: true };
});
// a newer version starting up asks this server to shut down. The header forces browsers into
// a CORS preflight (which fails), so no web page can trigger it; refused while an import is running.
router.post('/api/quit', (req) => {
  if (req.raw.headers['x-knightbase'] !== 'quit') throw new HttpError(403, 'Μη αποδεκτό αίτημα');
  if ([...lib.jobs.values()].some((j) => j.status === 'running')) throw new HttpError(409, 'Τρέχει εργασία');
  setTimeout(shutdown, 150);
  return { ok: true };
});
// Tactics (puzzles): an error here must not bring down the rest of the app
try {
  registerTactics(router, lib, analysis);
} catch (e) {
  console.error('Τακτική: δεν φορτώθηκε', e);
}

/** First run: register engines already installed on this machine. */
async function autoEngines(): Promise<void> {
  if (lib.settings.engines.length) return;
  for (const exe of discoverEngines().slice(0, 3)) {
    try {
      const idn = await probeEngine(exe, [], { search: true });
      const engines = [...lib.settings.engines, { id: Math.random().toString(36).slice(2, 10), name: idn.name, path: exe, options: engineLoad(64, 256), ...(idn.build ? { build: idn.build } : {}) }];
      lib.saveSettings({ engines, defaultEngine: lib.settings.defaultEngine ?? engines[0].id });
      console.log(`Βρέθηκε μηχανή: ${idn.name}`);
    } catch {
      // not a UCI engine
    }
  }
}

interface RunningServer {
  name?: string;
  version?: string;
  pid?: number;
}

/** Existing Ruru (or legacy SkakiBase) instance already responding on this port. */
async function runningServer(port: number): Promise<RunningServer | null> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/version`, { signal: AbortSignal.timeout(1500) });
    const v = (await r.json()) as RunningServer;
    return v.name === 'KnightBase' || v.name === 'SkakiBase' ? v : null;
  } catch {
    return null;
  }
}

/** Process listening on the port (for legacy versions without /api/quit); netstat prints state localized to the Windows UI language. */
function pidOnPort(port: number): number | null {
  try {
    const out = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', windowsHide: true });
    const m = new RegExp(`TCP\\s+127\\.0\\.0\\.1:${port}\\s+0\\.0\\.0\\.0:0\\s+\\S+\\s+(\\d+)`).exec(out);
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

/**
 * An older version is running (e.g. left open during an update): shut it down so the new code can run,
 * unless it has an active task (import, etc.). Its windows will reconnect and load the new version.
 */
async function replaceOlder(port: number, v: RunningServer): Promise<boolean> {
  if (v.name !== 'KnightBase' || !v.version || !newer(VERSION, v.version)) return false;
  const base = `http://127.0.0.1:${port}`;
  try {
    const jobs = (await (await fetch(`${base}/api/jobs`, { signal: AbortSignal.timeout(2000) })).json()) as Array<{ status?: string }>;
    if (jobs.some((j) => j.status === 'running')) return false;
  } catch {
    return false;
  }
  const asked = await fetch(`${base}/api/quit`, { method: 'POST', headers: { 'X-KnightBase': 'quit' }, signal: AbortSignal.timeout(2000) }).then(
    (r) => r.ok,
    () => false,
  );
  if (!asked) {
    const pid = v.pid ?? pidOnPort(port);
    if (!pid || pid === process.pid) return false;
    try {
      process.kill(pid);
    } catch {
      return false;
    }
  }
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 200));
    if (!(await runningServer(port))) return true;
  }
  return false;
}

async function start(): Promise<void> {
  const running = await runningServer(PORT);
  if (running && (await replaceOlder(PORT, running))) console.log(`Έκλεισε η παλιότερη έκδοση ${running.version}· ξεκινά η ${VERSION}.`);
  else if (running) {
    console.log('Το Ruru τρέχει ήδη.');
    // the running server opens the window: it owns the control channel and maximizes it
    if (args.has('--open')) {
      const ok = await fetch(`http://127.0.0.1:${PORT}/api/window/main`, { method: 'POST', signal: AbortSignal.timeout(3000) }).then(
        (r) => r.ok,
        () => false,
      );
      if (!ok) openWindow(`http://127.0.0.1:${PORT}`);
    }
    process.exit(0);
  }
  let port = PORT;
  for (;;) {
    try {
      await router.listen(port, '127.0.0.1');
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' || port > PORT + 20) throw e;
      port++;
    }
  }
  const url = `http://127.0.0.1:${port}`;
  appUrl = url;
  console.log(`Ruru: ${url}`);
  if (!router.staticDir) console.log('(το περιβάλλον δεν έχει χτιστεί — τρέξε «npm run build» ή «npm run dev»)');
  void autoEngines();
  // already-open windows (e.g. after a server restart): use the control channel (not in Electron)
  if (process.env.RURU_ELECTRON !== '1') connectBrowser(5);
  // --open: app mode with a window; --idle: same without opening a new window (e.g. server restart
  // while windows are already open)
  if (args.has('--open') || args.has('--idle')) {
    if (args.has('--open')) openWindow(url);
    // app mode: exit when all windows close (and no import is running)
    let idleSince = Date.now();
    setInterval(() => {
      const busy = [...lib.jobs.values()].some((j) => j.status === 'running');
      if (router.clientCount > 0 || busy) idleSince = Date.now();
      else if (Date.now() - idleSince > 90_000) shutdown();
    }, 15_000).unref();
  }
}

/** Opens Ruru in its own window (Edge/Chrome in app mode), maximized. */
function openWindow(url: string): void {
  // --start-maximized for a new Edge instance; for an already running Edge, maximize via the control channel
  maximizeOnOpen('main');
  openAppWindow(url, undefined, undefined, { maximized: true });
}

const shutdown = () => {
  analysis.closeAll();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
// if Electron exited abruptly (IPC lost): exit immediately, unless an import is running
// (in that case --idle shuts it down once the task finishes)
process.on('disconnect', () => {
  if (![...lib.jobs.values()].some((j) => j.status === 'running')) shutdown();
});

start().catch((e) => {
  console.error(e);
  process.exit(1);
});
