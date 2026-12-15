'use strict';

/**
 * Ruru Chess - Electron desktop wrapper.
 * Starts (or connects if the same/newer version is already running) the local Node 24 server (src/server/main.ts)
 * as a child process and opens native BrowserWindows with Ruru.ico, without Edge.
 */
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { app, BrowserWindow, Menu, desktopCapturer, dialog, screen, session, shell, systemPreferences } = require('electron');

const ROOT = path.resolve(__dirname, '..');
// Electron reads .ico only on Windows; PNG elsewhere (on macOS the window icon is unused)
const ICON_PATH = process.platform === 'win32' ? path.join(ROOT, 'Ruru.ico') : path.join(ROOT, 'public', 'icon.png');
const SPLASH_SCRIPT = path.join(ROOT, 'electron', 'updater-splash.ps1');
const SPLASH_ICON = path.join(ROOT, 'public', 'icon.png');
const LAUNCHER_EXE = path.join(ROOT, 'Ruru.exe');
const BUNDLED_NODE = process.platform === 'win32' ? path.join(ROOT, 'node', 'node.exe') : path.join(ROOT, 'node', 'bin', 'node');
/** Declared in /api/window/host: the server sends dialogs / "Show in folder" / zoom / screen snip / staged updates / splash only to hosts that support them. */
const HOST_CAPS = 'file-dialog,show-item,set-zoom,screen-snip,stage-update,update-splash';
const SERVER_ENTRY = path.join(ROOT, 'src', 'server', 'main.ts');
const DEFAULT_PORT = Number(process.env.KNIGHTBASE_PORT || 4747);
const APP_TITLE = 'Ruru Chess';
const APP_USER_MODEL_ID = 'com.ruruchess.ruru';
const APP_VERSION = (() => {
  try {
    return String(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '');
  } catch {
    return '';
  }
})();

const ALLOWED_PERMISSIONS = new Set([
  'media',
  'audioCapture',
  'videoCapture',
  'mediaKeySystem',
  'clipboard-read',
  'clipboard-sanitized-write',
  'fullscreen',
  'notifications',
]);

app.setName(APP_TITLE);
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_USER_MODEL_ID);
  const localAppData = process.env.LOCALAPPDATA || app.getPath('appData');
  app.setPath('userData', path.join(localAppData, 'Ruru', 'electron'));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

/** Same logic as src/server/rename.ts & paths.ts so Electron can read settings.json / errors.log before whenReady(). */
function resolveAppDir() {
  const home = os.homedir();
  let docs = home;
  if (process.platform === 'win32') {
    const cands = [path.join(home, 'Documents'), path.join(home, 'OneDrive', 'Documents'), path.join(home, 'OneDrive', 'Έγγραφα')];
    docs = cands.find((p) => fs.existsSync(p)) || home;
  } else if (process.platform === 'darwin') {
    const p = path.join(home, 'Documents');
    docs = fs.existsSync(p) ? p : home;
  } else {
    let xdgDocs;
    try {
      const cfg = process.env.XDG_CONFIG_HOME && path.isAbsolute(process.env.XDG_CONFIG_HOME) ? process.env.XDG_CONFIG_HOME : path.join(home, '.config');
      const txt = fs.readFileSync(path.join(cfg, 'user-dirs.dirs'), 'utf8');
      for (const line of txt.split(/\r?\n/)) {
        const m = /^\s*XDG_DOCUMENTS_DIR\s*=\s*"((?:[^"\\]|\\.)*)"\s*$/.exec(line);
        if (m) {
          const val = m[1].replace(/\\(.)/g, '$1');
          const d = val === '$HOME' || val.startsWith('$HOME/') ? path.join(home, val.slice('$HOME'.length)) : path.isAbsolute(val) ? val : undefined;
          if (d && path.resolve(d) !== path.resolve(home)) xdgDocs = d;
        }
      }
    } catch {
      // ignore missing xdg file
    }
    docs = [xdgDocs, path.join(home, 'Documents')].find((p) => p && fs.existsSync(p)) || home;
  }
  const prev = path.join(docs, 'KnightBase');
  const cur = fs.existsSync(prev) ? prev : path.join(docs, 'Ruru');
  const old = path.join(docs, 'SkakiBase');
  const dataDir = !fs.existsSync(cur) && fs.existsSync(old) ? old : cur;
  const sub = !fs.existsSync(path.join(dataDir, '.knightbase')) && fs.existsSync(path.join(dataDir, '.skakibase')) ? '.skakibase' : '.knightbase';
  return path.join(dataDir, sub);
}

const APP_DATA_DIR = resolveAppDir();
const ERROR_LOG = path.join(APP_DATA_DIR, 'errors.log');

function logElectronError(where, detail) {
  console.error(`[Ruru Electron] ${where}:`, detail);
  try {
    fs.mkdirSync(APP_DATA_DIR, { recursive: true });
    if (fs.existsSync(ERROR_LOG) && fs.statSync(ERROR_LOG).size > 1_000_000) fs.renameSync(ERROR_LOG, `${ERROR_LOG}.old`);
    fs.appendFileSync(ERROR_LOG, `${new Date().toISOString()} ${where} ${detail}\n`);
  } catch {
    // no write permission: log to console only
  }
}

function readSavedUiSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(APP_DATA_DIR, 'settings.json'), 'utf8'));
    return raw && typeof raw.ui === 'object' && raw.ui ? raw.ui : {};
  } catch {
    return {};
  }
}

const ZOOM_STEPS = [0.8, 0.9, 1.0, 1.1, 1.25, 1.4, 1.5, 1.6];
function clampZoomFactor(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.round(Math.min(1.6, Math.max(0.8, n)) * 100) / 100;
}

const initialUi = readSavedUiSettings();
if (initialUi.disableGpu === true) {
  app.disableHardwareAcceleration();
}
let currentZoomFactor = clampZoomFactor((Number(initialUi.uiZoom) || 100) / 100);

process.on('uncaughtException', (err) => {
  logElectronError('electron:uncaughtException', err && err.stack ? err.stack : String(err));
});
process.on('unhandledRejection', (err) => {
  logElectronError('electron:unhandledRejection', err instanceof Error ? err.stack || err.message : String(err));
});
app.on('child-process-gone', (_event, details) => {
  logElectronError('electron:child-process-gone', JSON.stringify(details));
});

/**
 * Windows: χωρίς γραμμή τίτλου· τα κουμπιά του παραθύρου (overlay) πάνω στη γραμμή καρτελών, στο χρώμα της
 * (`<meta name="theme-color">` της σελίδας). shortcut: μόνο Windows, όπου δοκιμάστηκε· macOS / Linux όπως πριν.
 */
const TITLEBAR_OVERLAY = process.platform === 'win32';
/**
 * το ύψος της .tabbar σε zoom 100% χωρίς την κάτω γραμμή της (42 − 1): αλλιώς τα κουμπιά του παραθύρου τη σκεπάζουν
 * και η γραμμή κόβεται πριν από αυτά (θέματα με μοτίβο)
 */
const TITLEBAR_H = 41;

/** Κουμπιά παραθύρου στο χρώμα της γραμμής καρτελών, με σύμβολα που διαβάζονται (σκούρα σε ανοιχτό φόντο). */
function titleBarColors(color) {
  const n = parseInt(String(color).slice(1, 7), 16);
  const light = Number.isFinite(n) && 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 160;
  return { color, symbolColor: light ? '#1b1b1b' : '#ffffff' };
}

function applyZoomToWindow(win) {
  if (!win || win.isDestroyed() || win.__ruruOverlay) return;
  try {
    win.webContents.setZoomFactor(currentZoomFactor);
    // η γραμμή καρτελών μεγαλώνει με το zoom· και τα κουμπιά του παραθύρου μαζί της
    if (win.__ruruTitleBar) win.setTitleBarOverlay({ height: Math.floor(TITLEBAR_H * currentZoomFactor) });
  } catch {
    // closing window
  }
}

function applyZoomToAll(factor) {
  currentZoomFactor = clampZoomFactor(factor);
  for (const w of BrowserWindow.getAllWindows()) applyZoomToWindow(w);
}

function persistZoomPercent(percent) {
  if (!serverUrl) return;
  void fetch(`${serverUrl}/api/settings/ui`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uiZoom: percent }),
    signal: AbortSignal.timeout(3000),
  }).catch(() => {
    // ignore if the server is shutting down
  });
}

function stepZoom(dir) {
  let next = 1.0;
  if (dir > 0) {
    next = ZOOM_STEPS.find((s) => s > currentZoomFactor + 0.005) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  } else if (dir < 0) {
    for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) {
      if (ZOOM_STEPS[i] < currentZoomFactor - 0.005) {
        next = ZOOM_STEPS[i];
        break;
      }
      if (i === 0) next = ZOOM_STEPS[0];
    }
  }
  applyZoomToAll(next);
  persistZoomPercent(Math.round(next * 100));
}

function attachZoomAndCrashHooks(wc) {
  wc.on('did-finish-load', () => {
    try {
      wc.setZoomFactor(currentZoomFactor);
    } catch {
      // ignore
    }
  });
  wc.on('render-process-gone', (_event, details) => {
    logElectronError('electron:render-process-gone', JSON.stringify(details));
  });
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const mod = process.platform === 'darwin' ? input.meta && !input.control && !input.alt : input.control && !input.meta && !input.alt;
    if (!mod) return;
    if (input.key === '+' || input.key === '=' || input.code === 'Equal' || input.code === 'NumpadAdd') {
      event.preventDefault();
      stepZoom(1);
    } else if (input.key === '-' || input.key === '_' || input.code === 'Minus' || input.code === 'NumpadSubtract') {
      event.preventDefault();
      stepZoom(-1);
    } else if (input.key === '0' || input.code === 'Digit0' || input.code === 'Numpad0') {
      event.preventDefault();
      stepZoom(0);
    }
  });
}

let serverUrl = '';
let serverOrigin = '';
let serverProc = null;
let ownsServer = false;
let hostReq = null;
let quitting = false;
/** Pending update waiting for the app to close ({ file, flags }, from runUpdate). */
let pendingUpdate = null;
/** Server stayed open to finish a task (stopServer): do not run the installer silently in that case. */
let serverKept = false;

/** Safe-close tracking (instead of DevTools CDP in Edge). */
const lastPrevent = new Map();
const askedAt = new Map();

function hasIcon() {
  return fs.existsSync(ICON_PATH);
}

/** 3.0.0 > 2.6.1 (three version numbers only, matching src/server/about.ts). */
function isNewer(a, b) {
  const pa = String(a || '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

function isLocalOrigin(rawUrl) {
  if (!rawUrl || !serverOrigin) return false;
  try {
    const u = new URL(rawUrl);
    if (u.origin === serverOrigin) return true;
    const s = new URL(serverOrigin);
    return u.protocol === s.protocol && u.port === s.port && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

function isExternalSafe(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:';
  } catch {
    return false;
  }
}

async function probeServer(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/version`, { signal: AbortSignal.timeout(1200) });
    if (!res.ok) return null;
    const data = await res.json();
    if (data && (data.name === 'KnightBase' || data.name === 'SkakiBase')) {
      return {
        url: `http://127.0.0.1:${port}`,
        name: String(data.name),
        version: data.version ? String(data.version) : '',
        pid: typeof data.pid === 'number' ? data.pid : null,
      };
    }
  } catch {
    // not running on this port yet
  }
  return null;
}

/**
 * Server message (IPC or /api/window/host): new window, external link (already validated by server), file
 * dialog, or "Show in folder". We open the link instead of the server: Electron is in foreground, so the
 * browser comes to the front. `reply`: the dialog response, via the same channel (IPC or POST /api/window/host/reply).
 */
function handleServerMessage(msg, reply) {
  if (!msg) return;
  if (msg.type === 'print-pdf') {
    void printHtmlToPdf(msg);
    return;
  }
  if (msg.type === 'file-dialog') {
    void showFileDialog(msg, reply);
    return;
  }
  if (msg.type === 'show-item') {
    showItem(msg.path);
    return;
  }
  if (msg.type === 'set-zoom') {
    applyZoomToAll(msg.factor);
    return;
  }
  if (msg.type === 'screen-snip') {
    void captureScreenSnip(msg, reply);
    return;
  }
  if (msg.type === 'stage-update') {
    stageUpdate(msg.url, msg.args);
    return;
  }
  if (typeof msg.url !== 'string') return;
  if (msg.type === 'open-link') {
    if (isExternalSafe(msg.url)) void shell.openExternal(msg.url);
    return;
  }
  if (msg.type === 'run-update') {
    runUpdate(msg.url, msg.args, msg.meta);
    return;
  }
  createWindow(msg.url, msg);
}

/**
 * Modal file dialog over the app window. The request is prepared by the server (fileDialog.ts): only type
 * validation here. Cancel or error: []. Without a valid id we do not reply (the server would not recognize it).
 */
async function showFileDialog(msg, reply) {
  const id = msg.id;
  if (typeof id !== 'string' || typeof reply !== 'function') return;
  let paths = [];
  try {
    const filters = (Array.isArray(msg.filters) ? msg.filters : [])
      .filter((f) => f && typeof f.name === 'string' && Array.isArray(f.extensions) && f.extensions.every((e) => typeof e === 'string'))
      .map((f) => ({ name: f.name, extensions: f.extensions }));
    const options = { filters };
    if (typeof msg.defaultPath === 'string' && msg.defaultPath) options.defaultPath = msg.defaultPath;
    const parent = BrowserWindow.getFocusedWindow() ?? undefined;
    if (msg.mode === 'save') {
      // overwrite prompt: Windows / macOS handle this natively, Linux only with this option
      options.properties = ['showOverwriteConfirmation'];
      const r = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
      paths = !r.canceled && r.filePath ? [r.filePath] : [];
    } else {
      options.properties = msg.multi === true ? ['openFile', 'multiSelections'] : ['openFile'];
      const r = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
      paths = r.canceled ? [] : r.filePaths;
    }
  } catch {
    paths = [];
  }
  reply({ type: 'host-reply', id, paths });
}

/**
 * "Show in folder": file -> selected in its folder; directory -> opened (on macOS selected in its parent,
 * because openPath on a .app bundle would launch it). Never call openPath on a file (it would open/execute it).
 */
function showItem(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p) || !fs.existsSync(p)) return;
  let isDir = false;
  try {
    isDir = fs.statSync(p).isDirectory();
  } catch {
    return;
  }
  if (isDir && process.platform !== 'darwin') void shell.openPath(p);
  else shell.showItemInFolder(p);
}

/** Reply to a server we did not start (one-way /api/window/host stream only): POST /api/window/host/reply. */
function postHostReply(baseUrl, body) {
  void fetch(`${baseUrl}/api/window/host/reply`, {
    method: 'POST',
    headers: { 'X-KnightBase': 'electron', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  }).catch(() => {
    // server closed: no longer waiting for a reply
  });
}

let snipSessionReady = false;
let snipInProgress = false;

function buildSnipOverlayHtml(imgFile, lang, opts = {}) {
  const multiLocked = Boolean(opts.multiLocked);
  const canMulti = Boolean(opts.canMulti) && !multiLocked;
  const stepLabel = typeof opts.stepLabel === 'string' ? opts.stepLabel : '';
  const hint = multiLocked
    ? lang === 'el'
      ? `${stepLabel ? stepLabel + ' · ' : ''}Σύρε για απόκομμα · Esc επιστροφή στη μπάρα`
      : `${stepLabel ? stepLabel + ' · ' : ''}Drag to snip · Esc back to bar`
    : lang === 'el'
      ? 'Σύρε για απόκομμα · Esc ή δεξί κλικ για ακύρωση'
      : 'Drag to snip · Esc or right-click to cancel';
  const multiLabel = lang === 'el' ? 'Πολλές σελίδες' : 'Multi-page';
  const multiTitle =
    lang === 'el'
      ? 'Κρατά το Ruru κρυμμένο με μικρή μπάρα ώστε να κάνεις scroll και να κόψεις κι άλλες σελίδες'
      : 'Keeps Ruru hidden with a small floating bar so you can scroll and snip more pages';
  const multiBtnHtml = canMulti
    ? `<button id="multiBtn" type="button" aria-pressed="false" title="${multiTitle}"><span class="dot"></span><span>${multiLabel}</span></button>`
    : '';
  return `<!DOCTYPE html>
<html lang="${lang === 'el' ? 'el' : 'en'}">
<head>
<meta charset="utf-8" />
<title>Ruru Snip</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; -webkit-user-select: none; }
  html, body { width: 100vw; height: 100vh; overflow: hidden; cursor: crosshair; background: #000; font-family: system-ui, -apple-system, sans-serif; }
  #bg { position: fixed; inset: 0; width: 100vw; height: 100vh; object-fit: fill; pointer-events: none; display: block; }
  #veil { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.38); pointer-events: none; }
  #sel { position: fixed; display: none; border: 2px solid #38bdf8; box-shadow: 0 0 0 99999px rgba(0, 0, 0, 0.45); pointer-events: none; }
  #dim { position: fixed; display: none; padding: 3px 8px; border-radius: 6px; background: rgba(15, 23, 42, 0.9); color: #f8fafc; font-size: 12px; font-weight: 600; pointer-events: none; white-space: nowrap; }
  #hint { position: fixed; top: 18px; left: 50%; transform: translateX(-50%); padding: 8px 14px; border-radius: 999px; background: rgba(15, 23, 42, 0.92); color: #f8fafc; font-size: 13px; font-weight: 500; box-shadow: 0 6px 24px rgba(0,0,0,0.45); border: 1px solid rgba(255,255,255,0.16); pointer-events: auto; cursor: default; white-space: nowrap; display: flex; align-items: center; gap: 12px; }
  #multiBtn { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; border: 1px solid rgba(148, 163, 184, 0.45); background: rgba(30, 41, 59, 0.9); color: #cbd5e1; font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; transition: background 0.12s, border-color 0.12s, color 0.12s; }
  #multiBtn:hover { border-color: #38bdf8; color: #f8fafc; }
  #multiBtn .dot { width: 8px; height: 8px; border-radius: 50%; background: rgba(148, 163, 184, 0.55); }
  #multiBtn.on { background: rgba(14, 165, 233, 0.25); border-color: #38bdf8; color: #e0f2fe; }
  #multiBtn.on .dot { background: #38bdf8; box-shadow: 0 0 6px #38bdf8; }
</style>
</head>
<body>
<img id="bg" src="${imgFile}" alt="" draggable="false" />
<div id="veil"></div>
<div id="sel"></div>
<div id="dim"></div>
<div id="hint"><span>${hint}</span>${multiBtnHtml}</div>
<script>
(() => {
  const veil = document.getElementById('veil');
  const sel = document.getElementById('sel');
  const dim = document.getElementById('dim');
  const hintEl = document.getElementById('hint');
  const multiBtn = document.getElementById('multiBtn');
  let multi = false;
  if (multiBtn) {
    multiBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      multi = !multi;
      multiBtn.classList.toggle('on', multi);
      multiBtn.setAttribute('aria-pressed', multi ? 'true' : 'false');
      document.title = 'ruru-snip:multi:' + (multi ? '1' : '0');
    });
  }
  let drag = null;
  let finished = false;
  const cancel = () => {
    if (finished) return;
    finished = true;
    document.title = 'ruru-snip:cancel';
  };
  const update = (x1, y1, x2, y2) => {
    const l = Math.max(0, Math.min(x1, x2));
    const t = Math.max(0, Math.min(y1, y2));
    const r = Math.min(window.innerWidth, Math.max(x1, x2));
    const b = Math.min(window.innerHeight, Math.max(y1, y2));
    const w = r - l;
    const h = b - t;
    veil.style.display = 'none';
    sel.style.display = 'block';
    sel.style.left = l + 'px';
    sel.style.top = t + 'px';
    sel.style.width = w + 'px';
    sel.style.height = h + 'px';
    dim.style.display = 'block';
    dim.textContent = Math.round(w) + ' × ' + Math.round(h);
    dim.style.left = Math.min(window.innerWidth - 95, l + 6) + 'px';
    dim.style.top = (t > 32 ? t - 28 : b + 6) + 'px';
    return { l, t, w, h };
  };
  window.addEventListener('pointerdown', (e) => {
    if (finished) return;
    if (hintEl && hintEl.contains(e.target)) return;
    if (e.button === 2) { cancel(); return; }
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY };
    update(drag.x, drag.y, drag.x, drag.y);
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag || finished) return;
    update(drag.x, drag.y, e.clientX, e.clientY);
  });
  window.addEventListener('pointerup', (e) => {
    if (!drag || finished) return;
    const box = update(drag.x, drag.y, e.clientX, e.clientY);
    drag = null;
    if (box.w < 16 || box.h < 16) {
      cancel();
      return;
    }
    finished = true;
    const fx = box.l / Math.max(1, window.innerWidth);
    const fy = box.t / Math.max(1, window.innerHeight);
    const fw = box.w / Math.max(1, window.innerWidth);
    const fh = box.h / Math.max(1, window.innerHeight);
    document.title = 'ruru-snip:done:' + [fx, fy, fw, fh].map((n) => n.toFixed(6)).join(',') + (multi ? ':multi' : '');
  });
  window.addEventListener('contextmenu', (e) => { e.preventDefault(); cancel(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); cancel(); } });
})();
</script>
</body>
</html>`;
}

function buildSnipBarHtml(lang, initTotal, initMax, initBatch) {
  const el = lang === 'el';
  const dragTip = el ? 'Σύρε για μετακίνηση' : 'Drag to move';
  const snipFirstTxt = el ? 'Κόψε απόκομμα' : 'Capture snip';
  const snipNextTxt = el ? 'Κόψε επόμενο' : 'Next snip';
  const doneTxt = el ? 'Τέλος' : 'Done';
  const undoTip = el ? 'Αναίρεση τελευταίου αποκόμματος' : 'Undo last snip';
  const cancelTip = el ? 'Ακύρωση και επιστροφή στο Ruru' : 'Cancel and return to Ruru';
  const scrollHint = el ? 'Κάνε scroll ->' : 'Scroll page ->';
  return `<!DOCTYPE html>
<html lang="${el ? 'el' : 'en'}">
<head>
<meta charset="utf-8" />
<title>Ruru Snip Bar</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; -webkit-user-select: none; }
  html, body { width: 100%; height: 100%; overflow: hidden; background: #0f172a; color: #f8fafc; font-family: system-ui, -apple-system, sans-serif; }
  #bar { width: 100%; height: 100%; display: flex; align-items: center; gap: 8px; padding: 0 10px; border: 1px solid rgba(148, 163, 184, 0.4); -webkit-app-region: drag; }
  .grip { color: #64748b; font-size: 14px; letter-spacing: -2px; padding: 0 2px; cursor: grab; }
  .cnt { padding: 3px 8px; border-radius: 999px; background: rgba(56, 189, 248, 0.16); color: #7dd3fc; font-size: 12px; font-weight: 700; white-space: nowrap; }
  .tip { color: #94a3b8; font-size: 12px; white-space: nowrap; }
  .spacer { flex: 1; }
  button { -webkit-app-region: no-drag; display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 32px; padding: 0 12px; border-radius: 8px; border: 1px solid rgba(148, 163, 184, 0.3); background: #1e293b; color: #f8fafc; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; white-space: nowrap; }
  button:hover:not(:disabled) { filter: brightness(1.12); }
  button:disabled { opacity: 0.45; cursor: default; }
  #nextBtn { background: #0284c7; border-color: #38bdf8; color: #fff; }
  #doneBtn { background: #15803d; border-color: #4ade80; color: #fff; }
  .icon { width: 32px; padding: 0; font-size: 14px; color: #cbd5e1; }
  .hide { display: none !important; }
</style>
</head>
<body>
<div id="bar">
  <span class="grip" title="${dragTip}">⋮⋮</span>
  <span id="cnt" class="cnt"></span>
  <span id="tip" class="tip">${scrollHint}</span>
  <span class="spacer"></span>
  <button id="nextBtn" type="button"></button>
  <button id="doneBtn" type="button">✓ ${doneTxt}</button>
  <button id="undoBtn" class="icon" type="button" title="${undoTip}">↩</button>
  <button id="cancelBtn" class="icon" type="button" title="${cancelTip}">✕</button>
</div>
<script>
(() => {
  const cnt = document.getElementById('cnt');
  const tip = document.getElementById('tip');
  const nextBtn = document.getElementById('nextBtn');
  const doneBtn = document.getElementById('doneBtn');
  const undoBtn = document.getElementById('undoBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  let seq = 0;
  const emit = (act) => {
    seq += 1;
    document.title = 'ruru-snipbar:' + act + ':' + seq;
  };
  nextBtn.addEventListener('click', () => { if (!nextBtn.disabled) emit('next'); });
  doneBtn.addEventListener('click', () => emit('done'));
  undoBtn.addEventListener('click', () => emit('undo'));
  cancelBtn.addEventListener('click', () => emit('cancel'));
  window.__updateBar = (total, maxSnips, batchCount) => {
    cnt.textContent = total + '/' + maxSnips;
    nextBtn.textContent = batchCount > 0 ? '✂ ${snipNextTxt}' : '✂ ${snipFirstTxt}';
    nextBtn.disabled = total >= maxSnips;
    tip.classList.toggle('hide', batchCount > 0);
    doneBtn.classList.toggle('hide', batchCount <= 0);
    undoBtn.classList.toggle('hide', batchCount <= 0);
  };
  window.__updateBar(${initTotal}, ${initMax}, ${initBatch});
})();
</script>
</body>
</html>`;
}

/**
 * Global screen snip: temporarily hides Ruru windows, captures all displays,
 * opens a fullscreen selection overlay on each display, crops with DPI precision, and returns PNG base64.
 * Also supports multiple pages with a small floating bar so the user can scroll through snips.
 */
async function captureScreenSnip(msg, reply) {
  const id = msg && msg.id;
  if (typeof id !== 'string' || typeof reply !== 'function') return;
  if (snipInProgress) {
    reply({ type: 'host-reply', id, snip: { error: 'busy' } });
    return;
  }
  if (process.platform === 'darwin' && typeof systemPreferences.getMediaAccessStatus === 'function') {
    const st = systemPreferences.getMediaAccessStatus('screen');
    if (st === 'denied' || st === 'restricted') {
      reply({ type: 'host-reply', id, snip: { error: 'screen-permission' } });
      return;
    }
  }

  snipInProgress = true;
  const lang = msg.lang === 'el' ? 'el' : 'en';
  const waitFirst = msg.waitFirst === true;
  const existingCount = Number.isFinite(Number(msg.existingCount))
    ? Math.max(0, Math.min(8, Math.round(Number(msg.existingCount))))
    : 0;
  const maxSnips = Number.isFinite(Number(msg.maxSnips))
    ? Math.max(1, Math.min(8, Math.round(Number(msg.maxSnips))))
    : 8;
  const focusedBefore = BrowserWindow.getFocusedWindow();
  const hiddenWins = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && !w.__ruruOverlay && w.isVisible());
  const activeOverlays = new Set();
  let barWin = null;
  let tmpDir = '';

  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  const finishReply = (items) => {
    if (!items.length) reply({ type: 'host-reply', id, snip: { cancelled: true } });
    else if (items.length === 1) reply({ type: 'host-reply', id, snip: items[0] });
    else reply({ type: 'host-reply', id, snip: { snips: items } });
  };

  try {
    const partition = 'ruru-snip-overlay';
    if (!snipSessionReady) {
      snipSessionReady = true;
      session.fromPartition(partition).webRequest.onBeforeRequest((details, callback) => {
        callback({ cancel: !String(details.url || '').startsWith('file://') });
      });
    }

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-snip-'));
    try {
      fs.chmodSync(tmpDir, 0o700);
    } catch {
      // Windows ignores chmod
    }

    for (const w of hiddenWins) w.hide();
    await delay(220);

    const captureOverlayOnce = async (round, overlayOpts) => {
      const displays = screen.getAllDisplays();
      const maxW = Math.min(4096, Math.max(1920, ...displays.map((d) => Math.round(d.size.width * (d.scaleFactor || 1)))));
      const maxH = Math.min(4096, Math.max(1080, ...displays.map((d) => Math.round(d.size.height * (d.scaleFactor || 1)))));
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: maxW, height: maxH },
      });

      const captures = [];
      displays.forEach((d, idx) => {
        const src = sources.find((s) => s.display_id && String(s.display_id) === String(d.id)) || sources[idx];
        if (src && src.thumbnail && !src.thumbnail.isEmpty()) {
          captures.push({ display: d, thumb: src.thumbnail });
        }
      });

      if (!captures.length) {
        return { error: process.platform === 'darwin' ? 'screen-permission' : 'capture-failed' };
      }

      const cursorDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const roundOverlays = [];

      let chosen;
      try {
        chosen = await new Promise((resolve) => {
          let settled = false;
          let sharedMulti = false;
          const finish = (val) => {
            if (settled) return;
            settled = true;
            resolve(val);
          };

          captures.forEach((cap, idx) => {
            const imgName = `screen-${round}-${idx}.png`;
            const htmlPath = path.join(tmpDir, `overlay-${round}-${idx}.html`);
            fs.writeFileSync(path.join(tmpDir, imgName), cap.thumb.toPNG());
            fs.writeFileSync(htmlPath, buildSnipOverlayHtml(imgName, lang, overlayOpts), 'utf8');

            const { x, y, width, height } = cap.display.bounds;
            const win = new BrowserWindow({
              x,
              y,
              width,
              height,
              show: false,
              frame: false,
              resizable: false,
              movable: false,
              minimizable: false,
              maximizable: false,
              skipTaskbar: true,
              alwaysOnTop: true,
              enableLargerThanScreen: true,
              hasShadow: false,
              backgroundColor: '#000000',
              webPreferences: {
                sandbox: true,
                contextIsolation: true,
                nodeIntegration: false,
                partition,
              },
            });
            win.__ruruOverlay = true;
            roundOverlays.push(win);
            activeOverlays.add(win);

            win.on('page-title-updated', (event, title) => {
              event.preventDefault();
              if (title === 'ruru-snip:multi:1' || title === 'ruru-snip:multi:0') {
                sharedMulti = title.endsWith(':1');
                return;
              }
              if (title === 'ruru-snip:cancel') {
                finish({ cancelled: true });
              } else if (title.startsWith('ruru-snip:done:')) {
                const raw = title.slice('ruru-snip:done:'.length);
                const multi = raw.endsWith(':multi') || sharedMulti;
                const coords = (raw.endsWith(':multi') ? raw.slice(0, -':multi'.length) : raw).split(',').map(Number);
                if (coords.length === 4 && coords.every(Number.isFinite)) {
                  finish({ cap, rect: { fx: coords[0], fy: coords[1], fw: coords[2], fh: coords[3] }, multi });
                } else {
                  finish({ cancelled: true });
                }
              }
            });
            win.webContents.on('before-input-event', (event, input) => {
              if (input.type === 'keyDown' && input.key === 'Escape') {
                event.preventDefault();
                finish({ cancelled: true });
              }
            });
            win.on('closed', () => finish({ cancelled: true }));
            win.once('ready-to-show', () => {
              if (settled || win.isDestroyed()) return;
              win.setBounds(cap.display.bounds);
              try {
                win.webContents.setZoomFactor(1);
              } catch {
                // ignore
              }
              win.setAlwaysOnTop(true, 'screen-saver');
              win.show();
              if (cap.display.id === cursorDisplay.id) win.focus();
            });
            void win.loadFile(htmlPath);
          });
        });
      } finally {
        for (const w of roundOverlays) {
          activeOverlays.delete(w);
          if (!w.isDestroyed()) w.destroy();
        }
      }

      if (!chosen || chosen.cancelled || !chosen.cap || !chosen.rect) {
        return { cancelled: true };
      }

      const { cap, rect } = chosen;
      const sz = cap.thumb.getSize();
      const cx = Math.max(0, Math.min(sz.width - 1, Math.round(rect.fx * sz.width)));
      const cy = Math.max(0, Math.min(sz.height - 1, Math.round(rect.fy * sz.height)));
      const cw = Math.max(1, Math.min(sz.width - cx, Math.round(rect.fw * sz.width)));
      const ch = Math.max(1, Math.min(sz.height - cy, Math.round(rect.fh * sz.height)));

      let cropped = cap.thumb.crop({ x: cx, y: cy, width: cw, height: ch });
      let pngBuf = cropped.toPNG();
      // keep PNG under the 8 MB limit of /api/book/snip-import even on 4K fullscreen
      if (pngBuf.length > 6 * 1024 * 1024) {
        const csz = cropped.getSize();
        if (csz.width > 2200) {
          cropped = cropped.resize({ width: 2200 });
          pngBuf = cropped.toPNG();
        }
      }
      const finalSz = cropped.getSize();
      const dpi = Math.round(Math.min(300, Math.max(140, 144 * (cap.display.scaleFactor || 1))));
      return {
        item: { png: pngBuf.toString('base64'), width: finalSz.width, height: finalSz.height, dpi },
        multi: Boolean(chosen.multi),
      };
    };

    const askBarAction = async (total, max, batchCount) => {
      if (!barWin || barWin.isDestroyed()) {
        const barW = 490;
        const barH = 52;
        const cursorDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
        const wa = cursorDisplay.workArea;
        const bx = Math.round(wa.x + (wa.width - barW) / 2);
        const by = wa.y + 14;
        const barHtml = path.join(tmpDir, 'snip-bar.html');
        fs.writeFileSync(barHtml, buildSnipBarHtml(lang, total, max, batchCount), 'utf8');

        barWin = new BrowserWindow({
          x: bx,
          y: by,
          width: barW,
          height: barH,
          show: false,
          frame: false,
          resizable: false,
          movable: true,
          minimizable: false,
          maximizable: false,
          skipTaskbar: true,
          alwaysOnTop: true,
          hasShadow: true,
          acceptFirstMouse: true,
          backgroundColor: '#0f172a',
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            partition,
          },
        });
        barWin.__ruruOverlay = true;
        await new Promise((resolve) => {
          let done = false;
          const ok = () => {
            if (done) return;
            done = true;
            resolve();
          };
          barWin.once('ready-to-show', ok);
          barWin.webContents.once('did-finish-load', ok);
          barWin.once('closed', ok);
          void barWin.loadFile(barHtml);
        });
        if (barWin.isDestroyed()) return 'cancel';
        try {
          barWin.webContents.setZoomFactor(1);
          barWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
        } catch {
          // ignore
        }
      } else {
        try {
          await barWin.webContents.executeJavaScript(`window.__updateBar(${total}, ${max}, ${batchCount})`);
        } catch {
          // ignore
        }
      }

      if (!barWin || barWin.isDestroyed()) return 'cancel';
      barWin.setAlwaysOnTop(true, 'screen-saver');
      barWin.showInactive();

      return await new Promise((resolve) => {
        let settled = false;
        const win = barWin;
        const done = (act) => {
          if (settled) return;
          settled = true;
          if (!win.isDestroyed()) {
            win.off('page-title-updated', onTitle);
            win.off('closed', onClosed);
          }
          resolve(act);
        };
        const onTitle = (event, title) => {
          event.preventDefault();
          if (!title.startsWith('ruru-snipbar:')) return;
          const act = title.split(':')[1];
          if (act === 'next' || act === 'done' || act === 'undo' || act === 'cancel') done(act);
        };
        const onClosed = () => done('cancel');
        win.on('page-title-updated', onTitle);
        win.on('closed', onClosed);
      });
    };

    const collected = [];
    let round = 0;
    let inBar = waitFirst;

    if (!inBar) {
      const remaining = maxSnips - existingCount;
      const first = await captureOverlayOnce(round++, { canMulti: remaining > 1, multiLocked: false });
      if (first.error) {
        reply({ type: 'host-reply', id, snip: { error: first.error } });
        return;
      }
      if (first.cancelled || !first.item) {
        reply({ type: 'host-reply', id, snip: { cancelled: true } });
        return;
      }
      collected.push(first.item);
      if (!first.multi || existingCount + collected.length >= maxSnips) {
        finishReply(collected);
        return;
      }
      inBar = true;
    }

    while (inBar) {
      const total = existingCount + collected.length;
      const action = await askBarAction(total, maxSnips, collected.length);
      if (action === 'cancel') {
        reply({ type: 'host-reply', id, snip: { cancelled: true } });
        return;
      }
      if (action === 'undo') {
        if (collected.length > 0) collected.pop();
        continue;
      }
      if (action === 'done') {
        finishReply(collected);
        return;
      }
      if (action === 'next') {
        if (existingCount + collected.length >= maxSnips) continue;
        if (barWin && !barWin.isDestroyed()) barWin.hide();
        await delay(170);
        const nextNum = existingCount + collected.length + 1;
        const stepLabel = lang === 'el' ? `Απόκομμα ${nextNum}/${maxSnips}` : `Snip ${nextNum}/${maxSnips}`;
        const next = await captureOverlayOnce(round++, { canMulti: false, multiLocked: true, stepLabel });
        if (next.error) {
          if (collected.length > 0) finishReply(collected);
          else reply({ type: 'host-reply', id, snip: { error: next.error } });
          return;
        }
        if (!next.cancelled && next.item) {
          collected.push(next.item);
          if (existingCount + collected.length >= maxSnips) {
            finishReply(collected);
            return;
          }
        }
      }
    }
  } catch (err) {
    logElectronError('electron:screen-snip', err instanceof Error ? err.stack || err.message : String(err));
    reply({ type: 'host-reply', id, snip: { error: 'capture-failed' } });
  } finally {
    for (const w of activeOverlays) {
      if (!w.isDestroyed()) w.destroy();
    }
    if (barWin && !barWin.isDestroyed()) barWin.destroy();
    if (tmpDir) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup error
      }
    }
    for (const w of hiddenWins) {
      if (!w.isDestroyed()) w.show();
    }
    if (focusedBefore && !focusedBefore.isDestroyed()) {
      if (focusedBefore.isMinimized()) focusedBefore.restore();
      focusedBefore.focus();
    }
    snipInProgress = false;
  }
}

let pdfPrintSessionReady = false;
/**
 * Hidden offline printing of local HTML (from EPUB) to PDF, with `javascript: false` and blocking all non-`file://` requests.
 */
async function printHtmlToPdf(msg) {
  const id = msg && msg.id;
  const reply = (ok, error) => {
    if (serverProc && serverProc.connected) {
      serverProc.send({ type: 'print-pdf-done', id, ok, ...(error ? { error: String(error) } : {}) });
    }
  };
  let win = null;
  try {
    if (typeof msg.htmlPath !== 'string' || typeof msg.pdfPath !== 'string' || !fs.existsSync(msg.htmlPath)) {
      throw new Error('Δεν βρέθηκε το προσωρινό HTML για εκτύπωση.');
    }
    const partition = 'ruru-pdf-print';
    if (!pdfPrintSessionReady) {
      pdfPrintSessionReady = true;
      session.fromPartition(partition).webRequest.onBeforeRequest((details, callback) => {
        callback({ cancel: !String(details.url || '').startsWith('file://') });
      });
    }
    win = new BrowserWindow({
      show: false,
      webPreferences: {
        javascript: false,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        partition,
      },
    });
    await win.loadFile(msg.htmlPath);
    const pdfBuf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
    fs.writeFileSync(msg.pdfPath, pdfBuf);
    reply(true);
  } catch (err) {
    reply(false, err instanceof Error ? err.message : String(err));
  } finally {
    if (win && !win.isDestroyed()) win.destroy();
  }
}

const ALLOWED_UPDATE_ARGS = new Set(['/SILENT', '/VERYSILENT', '/CLOSEAPPLICATIONS', '/SUPPRESSMSGBOXES', '/NORESTART', '/NORELAUNCH']);

function sanitizeUpdateArgs(args) {
  return (Array.isArray(args) ? args : []).filter((a) => typeof a === 'string' && ALLOWED_UPDATE_ARGS.has(a));
}

function isValidSetupFile(file) {
  return typeof file === 'string' && /^Ruru-Chess-Setup-\d+\.\d+\.\d+\.exe$/.test(path.basename(file)) && fs.existsSync(file);
}

/**
 * Arms (or disarms when `!file`) a verified installer to run silently on app quit, without closing windows.
 */
function stageUpdate(file, args) {
  if (!file) {
    pendingUpdate = null;
    return;
  }
  if (!isValidSetupFile(file)) return;
  pendingUpdate = { file, flags: sanitizeUpdateArgs(args), silentOnly: true };
}

/**
 * One-click update: the new version installer (downloaded and SHA-256 verified by the server) launches
 * only after the app exits (will-quit) so its files can be replaced; it reopens the app at the end.
 * Windows close just like clicking X, game windows etc. first and the main window last: a modified game prompts
 * "Save?" and, if the user keeps the window open, the app stays running (with the server) and the update
 * runs when they close it. (Calling app.quit() here would stop the server before the prompt.)
 */
function sanitizeSplashMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const version = typeof raw.version === 'string' && /^\d+\.\d+\.\d+$/.test(raw.version) ? raw.version : '';
  const l = raw.labels && typeof raw.labels === 'object' ? raw.labels : null;
  if (!version || !l) return null;
  const pick = (k) => (typeof l[k] === 'string' ? l[k].slice(0, 160) : '');
  const labels = {
    title: pick('title'),
    preparing: pick('preparing'),
    installing: pick('installing'),
    finishing: pick('finishing'),
    launching: pick('launching'),
    error: pick('error'),
    close: pick('close'),
  };
  if (!labels.installing || !labels.launching) return null;
  return { version, labels };
}

function runUpdate(file, args, meta) {
  if (!isValidSetupFile(file)) return;
  const flags = sanitizeUpdateArgs(args);
  pendingUpdate = { file, flags, silentOnly: false, meta: sanitizeSplashMeta(meta) };
  const wins = BrowserWindow.getAllWindows().filter((w) => !w.__ruruOverlay);
  const main = wins.find((w) => !w.webContents.getURL().includes('#open=')) || wins[0];
  const others = wins.filter((w) => w !== main);
  const closeMain = () => {
    if (main && !main.isDestroyed() && others.every((w) => w.isDestroyed())) main.close();
  };
  for (const w of others) {
    w.once('closed', closeMain);
    w.close();
  }
  closeMain();
}

function connectWindowHost(baseUrl) {
  if (hostReq) {
    hostReq.destroy();
    hostReq = null;
  }
  let buf = '';
  const req = http.get(
    `${baseUrl}/api/window/host`,
    { headers: { 'X-KnightBase': 'electron', 'X-Ruru-Host-Caps': HOST_CAPS } },
    (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return;
      }
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf('\n')) !== -1) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line) continue;
          try {
            handleServerMessage(JSON.parse(line), (body) => postHostReply(baseUrl, body));
          } catch {
            // ignore invalid line
          }
        }
      });
    },
  );
  req.on('error', () => {
    // server closed or disconnected
  });
  hostReq = req;
}

/**
 * Server Node binary: bundled first, otherwise system Node. On macOS an app launched from Finder lacks
 * the shell PATH, so also check Homebrew and /usr/local directories.
 */
function nodeExecutable() {
  if (fs.existsSync(BUNDLED_NODE)) return BUNDLED_NODE;
  if (process.platform !== 'win32') {
    const onPath = (process.env.PATH || '').split(path.delimiter).some((d) => path.isAbsolute(d) && fs.existsSync(path.join(d, 'node')));
    if (!onPath) {
      const found = ['/opt/homebrew/bin/node', '/usr/local/bin/node'].find((p) => fs.existsSync(p));
      if (found) return found;
    }
  }
  return 'node';
}

async function startOrConnectServer() {
  const existing = await probeServer(DEFAULT_PORT);
  // If an older version is running (e.g. during upgrade), let main.ts replace it (replaceOlder)
  const existingIsOlder = Boolean(existing && existing.name === 'KnightBase' && existing.version && APP_VERSION && isNewer(APP_VERSION, existing.version));
  if (existing && !existingIsOlder) {
    serverUrl = existing.url;
    serverOrigin = new URL(existing.url).origin;
    ownsServer = false;
    connectWindowHost(existing.url);
    return existing.url;
  }

  const nodeExe = nodeExecutable();
  // --idle: if an import is running when windows close, the server finishes the job and exits on its own
  const child = spawn(nodeExe, [SERVER_ENTRY, '--idle'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
    env: { ...process.env, RURU_ELECTRON: '1' },
  });
  serverProc = child;
  ownsServer = true;

  let detectedUrl = '';
  let earlyError = null;
  let exitedCleanly = false;

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    process.stdout.write(chunk);
    const m = /Ruru:\s*(http:\/\/127\.0\.0\.1:\d+)/.exec(chunk);
    if (m) detectedUrl = m[1];
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => process.stderr.write(chunk));

  child.on('message', (msg) =>
    handleServerMessage(msg, (body) => {
      if (child.connected) child.send(body);
    }),
  );

  child.on('error', (err) => {
    earlyError = err;
  });
  child.on('exit', (code, signal) => {
    if (!serverUrl) {
      if (code === 0 && !signal) exitedCleanly = true;
      else if (!earlyError) earlyError = new Error(`Ο τοπικός server τερμάτισε πρόωρα (code=${code}, signal=${signal}).`);
    }
    if (serverProc === child) serverProc = null;
  });

  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (earlyError) throw earlyError;
    if (exitedCleanly) {
      // main.ts exited with code=0 because the previous server was already running (e.g. with an active import)
      const fallback = await probeServer(DEFAULT_PORT);
      if (fallback) {
        serverUrl = fallback.url;
        serverOrigin = new URL(fallback.url).origin;
        ownsServer = false;
        connectWindowHost(fallback.url);
        return fallback.url;
      }
      throw new Error('Ο τοπικός server τερμάτισε χωρίς να ακούει σε θύρα.');
    }
    const candidatePort = detectedUrl ? Number(new URL(detectedUrl).port) : DEFAULT_PORT;
    const ready = await probeServer(candidatePort);
    // When replacing an older version, wait for the NEW server to respond (not the old pid)
    const isNewServer = Boolean(ready && (!existingIsOlder || detectedUrl || (existing && ready.pid !== existing.pid)));
    if (isNewServer) {
      serverUrl = ready.url;
      serverOrigin = new URL(ready.url).origin;
      return ready.url;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Ο τοπικός server του Ruru δεν απάντησε έγκαιρα.');
}

async function stopServer() {
  if (hostReq) {
    hostReq.destroy();
    hostReq = null;
  }
  const child = serverProc;
  if (!ownsServer || !child || child.exitCode !== null) return;

  const exited = new Promise((resolve) => {
    child.once('exit', () => resolve(true));
  });

  let busyJob = false;
  if (serverUrl) {
    try {
      const res = await fetch(`${serverUrl}/api/quit`, {
        method: 'POST',
        headers: { 'X-KnightBase': 'quit' },
        signal: AbortSignal.timeout(1500),
      });
      if (res.status === 409) busyJob = true;
    } catch {
      // fall back to kill below
    }
  }

  if (busyJob) {
    // Import/task running: do not kill the server - let it finish and exit on its own (--idle)
    serverKept = true;
    if (child.connected) child.disconnect();
    if (child.stdout) child.stdout.unref();
    if (child.stderr) child.stderr.unref();
    child.unref();
    serverProc = null;
    return;
  }

  const clean = await Promise.race([exited, new Promise((resolve) => setTimeout(() => resolve(false), 1500))]);
  if (!clean && child.exitCode === null) {
    try {
      child.kill('SIGTERM');
    } catch {
      // already terminated
    }
    const afterTerm = await Promise.race([exited, new Promise((resolve) => setTimeout(() => resolve(false), 1000))]);
    if (!afterTerm && child.exitCode === null) {
      try {
        child.kill('SIGKILL');
      } catch {
        // already terminated
      }
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 500))]);
    }
  }
  serverProc = null;
}

function setupSession() {
  const ses = session.defaultSession;

  // WebRTC voice/camera + clipboard/fullscreen only for the local Ruru server
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const originUrl = (details && details.requestingUrl) || (wc && wc.getURL()) || '';
    callback(ALLOWED_PERMISSIONS.has(permission) && isLocalOrigin(originUrl));
  });
  ses.setPermissionCheckHandler((wc, permission, requestingOrigin) => {
    const originUrl = requestingOrigin || (wc && wc.getURL()) || '';
    return ALLOWED_PERMISSIONS.has(permission) && isLocalOrigin(originUrl);
  });

  // Record when the page displayed its own "Save?" prompt
  ses.webRequest.onCompleted({ urls: [`${serverOrigin}/api/window/asked`] }, (details) => {
    if (details.webContentsId) askedAt.set(details.webContentsId, Date.now());
  });

  // YouTube embed from local 127.0.0.1: avoid Error 153 / unavailable when Referer is missing or local
  ses.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube-nocookie.com/*', 'https://www.youtube.com/*'] }, (details, callback) => {
    const headers = { ...details.requestHeaders };
    const ref = headers.Referer || headers.referer || '';
    if (!ref || ref.startsWith('http://127.0.0.1') || ref.startsWith('http://localhost')) {
      delete headers.referer;
      headers.Referer = 'https://ruruchess.com/';
    }
    callback({ requestHeaders: headers });
  });
}

function applyTaskbarDetails(win) {
  if (process.platform !== 'win32') return;
  const hasLauncher = fs.existsSync(LAUNCHER_EXE);
  win.setAppDetails({
    appId: APP_USER_MODEL_ID,
    appIconPath: hasIcon() ? ICON_PATH : undefined,
    appIconIndex: 0,
    ...(hasLauncher ? { relaunchCommand: `"${LAUNCHER_EXE}"`, relaunchDisplayName: APP_TITLE } : {}),
  });
}

/** Same navigation & external link checks across all windows (including popups opened from the page, e.g. print). */
function attachNavigationGuards(wc) {
  wc.setWindowOpenHandler(({ url }) => {
    if (!url || url === 'about:blank' || isLocalOrigin(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          title: APP_TITLE,
          icon: hasIcon() ? ICON_PATH : undefined,
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (isExternalSafe(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  wc.on('did-create-window', (childWin) => {
    applyTaskbarDetails(childWin);
    attachNavigationGuards(childWin.webContents);
    attachZoomAndCrashHooks(childWin.webContents);
    applyZoomToWindow(childWin);
  });

  wc.on('will-navigate', (event, url) => {
    if (url === 'about:blank' || isLocalOrigin(url)) return;
    event.preventDefault();
    if (isExternalSafe(url)) void shell.openExternal(url);
  });
}

function createWindow(targetUrl, opts = {}) {
  if (!isLocalOrigin(targetUrl)) return null;

  const width = Math.max(400, Number(opts.size && opts.size.w) || 1400);
  const height = Math.max(300, Number(opts.size && opts.size.h) || 920);
  const pos = opts.pos && Number.isFinite(opts.pos.x) && Number.isFinite(opts.pos.y) ? { x: Math.round(opts.pos.x), y: Math.round(opts.pos.y) } : {};

  const isLinux = process.platform === 'linux';
  const win = new BrowserWindow({
    width,
    height,
    ...pos,
    title: APP_TITLE,
    icon: hasIcon() ? ICON_PATH : undefined,
    // Linux Wayland / COSMIC: a hidden window (show: false) often never gets a frame callback and never emits ready-to-show
    show: isLinux,
    autoHideMenuBar: true,
    ...(TITLEBAR_OVERLAY ? { titleBarStyle: 'hidden', titleBarOverlay: { ...titleBarColors('#1f3d66'), height: TITLEBAR_H } } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  applyTaskbarDetails(win);

  const wc = win.webContents;
  const wcId = wc.id;

  if (TITLEBAR_OVERLAY) {
    win.__ruruTitleBar = true;
    wc.on('did-change-theme-color', (_e, color) => {
      if (color && !win.isDestroyed()) win.setTitleBarOverlay(titleBarColors(color));
    });
  }

  attachNavigationGuards(wc);
  attachZoomAndCrashHooks(wc);

  // Safe close with unsaved changes:
  // Electron keeps the window open automatically without a browser prompt when the page cancels beforeunload,
  // allowing the app's "Save?" prompt to appear. If the page froze, a 2nd X click closes it.
  wc.on('will-prevent-unload', (event) => {
    const now = Date.now();
    const prev = lastPrevent.get(wcId);
    const asked = askedAt.get(wcId) || 0;
    const stuck = prev !== undefined && now - prev < 10_000 && asked < prev;
    lastPrevent.set(wcId, now);
    if (stuck) event.preventDefault();
  });

  let revealed = false;
  const reveal = () => {
    if (revealed || win.isDestroyed()) return;
    revealed = true;
    clearTimeout(revealTimer);
    applyZoomToWindow(win);
    if (isLinux) {
      // Linux/Wayland: always call show() before maximize(), and focus() to bring it to front
      if (!win.isVisible()) win.show();
      if (opts.maximized && !win.isMaximized()) win.maximize();
      win.focus();
    } else {
      if (opts.maximized) win.maximize();
      win.show();
    }
  };
  const revealTimer = setTimeout(reveal, isLinux ? 400 : 1500);
  win.once('ready-to-show', reveal);
  wc.once('did-finish-load', reveal);

  win.on('closed', () => {
    clearTimeout(revealTimer);
    lastPrevent.delete(wcId);
    askedAt.delete(wcId);
  });

  void win.loadURL(targetUrl);
  return win;
}

/** Bring the main window (not a game window) to front; if none exists, open a new one (once the server is ready). */
function focusMainWindow() {
  const wins = BrowserWindow.getAllWindows().filter((w) => !w.__ruruOverlay);
  const mainWin = wins.find((w) => !w.webContents.getURL().includes('#open=')) || wins[0];
  if (mainWin) {
    if (mainWin.isMinimized()) mainWin.restore();
    if (!mainWin.isVisible()) mainWin.show();
    mainWin.focus();
  } else if (serverUrl) {
    createWindow(serverUrl, { maximized: true });
  }
}

app.on('second-instance', focusMainWindow);

// macOS: Dock icon click (also fires on first launch before the server is ready: no-op then)
app.on('activate', focusMainWindow);

app.on('window-all-closed', () => {
  app.quit();
});

app.on('before-quit', (event) => {
  if (quitting) return;
  if (!ownsServer || !serverProc || serverProc.exitCode !== null) {
    if (hostReq) {
      hostReq.destroy();
      hostReq = null;
    }
    return;
  }
  event.preventDefault();
  quitting = true;
  void stopServer().finally(() => {
    app.quit();
    if (!pendingUpdate) {
      setTimeout(() => app.exit(0), 2000).unref();
    }
  });
});

// One-click / on-close update: windows closed and server stopped, so launch the installer now.
// For staged silent-on-close updates (`silentOnly`), bail out quietly if we do not own the stopped server
// (e.g. background import still running or shared server from another launch) instead of popping a wizard.
app.on('will-quit', (event) => {
  const upd = pendingUpdate;
  pendingUpdate = null;
  if (!upd || !fs.existsSync(upd.file)) return;
  const silent = ownsServer && !serverKept;
  if (upd.silentOnly && !silent) return;
  event.preventDefault();

  const fallbackDirect = (args) => {
    const child = spawn(upd.file, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.once('spawn', () => {
      child.unref();
      app.quit();
    });
    child.once('error', () => {
      if (upd.silentOnly) app.quit();
      else void shell.openPath(upd.file).finally(() => app.quit());
    });
  };

  if (!upd.silentOnly && silent && process.platform === 'win32' && upd.meta && fs.existsSync(SPLASH_SCRIPT)) {
    try {
      const tmp = os.tmpdir();
      const stamp = `ruru-updater-${process.pid}`;
      const tmpPs1 = path.join(tmp, `${stamp}.ps1`);
      const tmpJson = path.join(tmp, `${stamp}.json`);
      const tmpPng = path.join(tmp, `${stamp}.png`);
      fs.copyFileSync(SPLASH_SCRIPT, tmpPs1);
      let iconCopy = '';
      if (fs.existsSync(SPLASH_ICON)) {
        fs.copyFileSync(SPLASH_ICON, tmpPng);
        iconCopy = tmpPng;
      }
      const cfg = {
        parentPid: process.pid,
        installer: upd.file,
        installerArgs: upd.flags,
        relaunchExe: fs.existsSync(LAUNCHER_EXE) ? LAUNCHER_EXE : '',
        icon: iconCopy,
        version: upd.meta.version,
        labels: upd.meta.labels,
      };
      fs.writeFileSync(tmpJson, JSON.stringify(cfg, null, 2), 'utf8');
      const ps = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-STA', '-ExecutionPolicy', 'Bypass', '-File', tmpPs1, '-ConfigPath', tmpJson],
        { detached: true, stdio: 'ignore', windowsHide: true },
      );
      let settled = false;
      let timer = null;
      const runFallback = () => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        fallbackDirect(['/SILENT', '/CLOSEAPPLICATIONS', '/SUPPRESSMSGBOXES', '/NORESTART']);
      };
      ps.once('spawn', () => {
        // Wait briefly so if Windows Group Policy blocks .ps1 execution (immediate non-zero exit),
        // we fall back to running Inno Setup directly instead of dropping the update.
        timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          ps.unref();
          app.quit();
        }, 700);
      });
      ps.once('exit', (code) => {
        if (!settled && code !== 0) runFallback();
      });
      ps.once('error', runFallback);
      return;
    } catch {
      fallbackDirect(['/SILENT', '/CLOSEAPPLICATIONS', '/SUPPRESSMSGBOXES', '/NORESTART']);
      return;
    }
  }

  fallbackDirect(silent ? upd.flags : []);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (!quitting) app.quit();
  });
}

app
  .whenReady()
  .then(async () => {
    // on macOS without a menu Cmd+C/V/X/A/Z/Q/W/M do not work: keep only basics (app, edit, window; Electron's
    // windowMenu lacks "Close" on macOS, hence our own submenu)
    Menu.setApplicationMenu(
      process.platform === 'darwin'
        ? Menu.buildFromTemplate([
            { role: 'appMenu' },
            { role: 'editMenu' },
            { role: 'windowMenu', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }, { type: 'separator' }, { role: 'front' }] },
          ])
        : null,
    );
    const url = await startOrConnectServer();
    setupSession();
    createWindow(url, { maximized: true });
  })
  .catch((err) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[Ruru Electron]', msg);
    if (app.isReady()) dialog.showErrorBox(APP_TITLE, msg);
    void stopServer().finally(() => app.exit(1));
  });
