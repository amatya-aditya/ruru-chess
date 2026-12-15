// UI end-to-end checks before each release: `npm run e2e` (run `vite build` first, then this).
// Like smoke.mjs: dedicated server on a free port with a temporary home directory (USERPROFILE / APPDATA /
// LOCALAPPDATA on Windows, HOME / XDG_DATA_HOME / XDG_CONFIG_HOME on Linux / macOS), so it never touches the
// user's server (4747), databases, or settings.
// The UI (dist/web) launches headless via playwright-core using an installed browser (no download):
// Microsoft Edge, otherwise Google Chrome, otherwise whatever findChromium finds (Chromium on Linux, etc.).
// Everything in tabs, with no onboarding wizard and no piece animations; no blind sleeps:
// each step waits for a condition (element, board FEN, server response).
// At the end, stops the server and deletes the temporary directory.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'knightbase-e2e-'));
const docs = path.join(home, 'Documents');
fs.mkdirSync(docs, { recursive: true });

const DB_NAME = 'Δοκιμή e2e';
const PGN = `[Event "Smoke"]
[Site "Moscow"]
[Date "1985.10.15"]
[Round "1"]
[White "Kasparov, Garry"]
[Black "Karpov, Anatoly"]
[Result "1-0"]

1. e4 e5 2. Nf3 (2. f4 exf4) 2... Nc6 {σχόλιο} 3. Bb5 a6! 1-0

[Event "Smoke"]
[Site "Moscow"]
[Date "1985.10.16"]
[Round "2"]
[White "Karpov, Anatoly"]
[Black "Kasparov, Garry"]
[Result "1/2-1/2"]

1. d4 d5 2. c4 1/2-1/2

[Event "Πρωτάθλημα"]
[Site "Αθήνα"]
[Date "2020.01.01"]
[Round "1"]
[White "Μπανίκας, Χρήστος"]
[Black "Kasparov, Garry"]
[Result "*"]
[SetUp "1"]
[FEN "4k3/8/8/8/8/8/8/4K2R w K - 0 1"]

1. O-O Kd7 *

[Event "Ανοιχτό"]
[Site "Θεσσαλονίκη"]
[Date "2021.05.05"]
[Round "3"]
[White "Anand, Viswanathan"]
[Black "Μπανίκας, Χρήστος"]
[Result "1/2-1/2"]

1. e4 e5 2. Nf3 Nf6 1/2-1/2
`;

const FEN = {
  start: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  e4e5: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
  nf3: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
  f4: 'rnbqkbnr/pppp1ppp/8/4p3/4PP2/8/PPPP2PP/RNBQKBNR b KQkq - 0 2',
  exf4: 'rnbqkbnr/pppp1ppp/8/8/4Pp2/8/PPPP2PP/RNBQKBNR w KQkq - 0 3',
  nc6: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
  end: 'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4',
  ba4: 'r1bqkbnr/1ppp1ppp/p1n5/4p3/B3P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 1 4',
  nf6: 'r1bqkb1r/1ppp1ppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 5',
  nc3: 'r1bqkb1r/1ppp1ppp/p1n2n2/4p3/B3P3/2N2N2/PPPP1PPP/R1BQK2R b KQkq - 3 5',
};

const results = [];
/** page errors (console, exceptions, 5xx responses) and server errors, checked at the end */
const errors = [];
let base = '';
let server = null;
let serverLog = '';
let serverErr = '';
let browser = null;
let page = null;

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ok(method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  if (res.status !== 200) throw new Error(`${method} ${url} → ${res.status} ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function check(name, fn) {
  const t = Date.now();
  try {
    const note = await fn();
    results.push({ name, ok: true });
    console.log(`  ✓ ${name}${note ? ` — ${note}` : ''} (${Date.now() - t} ms)`);
  } catch (e) {
    results.push({ name, ok: false });
    console.log(`  ✗ ${name}: ${e.message.split('\n').slice(0, 4).join('\n    ')}`);
    if (page) {
      const shot = path.join(os.tmpdir(), `knightbase-e2e-fail-${results.length}.png`);
      await page.screenshot({ path: shot }).then(() => console.log(`    (εικόνα: ${shot})`)).catch(() => {});
    }
  }
}

/** Waits for all database jobs (import, indexing) to finish. */
async function waitJobs(dbId, timeoutMs = 30_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const jobs = await ok('GET', '/api/jobs');
    const mine = jobs.filter((j) => j.dbId === dbId);
    const failed = mine.find((j) => j.status === 'error');
    if (failed) throw new Error(`η εργασία «${failed.title}» απέτυχε: ${failed.error ?? failed.message ?? ''}`);
    if (!mine.some((j) => j.status === 'running')) return;
    if (Date.now() > until) throw new Error('οι εργασίες δεν τελείωσαν εγκαίρως');
    await sleep(100);
  }
}

async function startServer() {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    KNIGHTBASE_PORT: String(port),
    USERPROFILE: home,
    HOME: home,
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    // Linux: local data and user-dirs.dirs scoped to the temporary home directory (ignored on Windows / macOS)
    XDG_DATA_HOME: path.join(home, '.local', 'share'),
    XDG_CONFIG_HOME: path.join(home, '.config'),
  };
  server = spawn(process.execPath, [path.join(root, 'src', 'server', 'main.ts')], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  server.stdout.on('data', (d) => (serverLog += d));
  server.stderr.on('data', (d) => {
    serverLog += d;
    serverErr += d;
  });
  const until = Date.now() + 30_000;
  for (;;) {
    if (server.exitCode !== null) throw new Error(`ο server σταμάτησε (κωδικός ${server.exitCode}):\n${serverLog}`);
    try {
      return await (await fetch(`${base}/api/version`, { signal: AbortSignal.timeout(1000) })).json();
    } catch {
      if (Date.now() > until) throw new Error(`ο server δεν απάντησε σε 30″:\n${serverLog}`);
      await sleep(250);
    }
  }
}

/** Headless browser without downloading: Edge, otherwise Chrome, otherwise system Chromium-based browser (desktop.ts). */
async function launchBrowser() {
  const tried = [];
  const first = (e) => e.message.split('\n')[0];
  for (const [channel, name] of [['msedge', 'Microsoft Edge'], ['chrome', 'Google Chrome']]) {
    try {
      return { browser: await chromium.launch({ channel }), name };
    } catch (e) {
      tried.push(`${name} (channel ${channel}): ${first(e)}`);
    }
  }
  const { findChromium } = await import('../src/server/desktop.ts');
  const exe = findChromium();
  if (exe) {
    try {
      return { browser: await chromium.launch({ executablePath: exe }), name: exe };
    } catch (e) {
      tried.push(`${exe}: ${first(e)}`);
    }
  } else tried.push('findChromium: δεν βρέθηκε browser τύπου Chromium');
  throw new Error(`δεν άνοιξε κανένας browser (Edge, Chrome ή Chromium):\n    ${tried.join('\n    ')}`);
}

// ---------------------------------------------------------------------------
// page helpers

/** the active window (other tabs remain hidden in the DOM) */
const win = () => page.locator('section.window.active');
const board = () => win().locator('svg.board');
const tabClose = () => page.locator('.tab.active .tab-close');

/** the active window's board displays this position (its aria-label holds the FEN) */
async function waitFen(fen) {
  try {
    await win().locator(`svg.board[aria-label="Σκακιέρα: ${fen}"]`).waitFor();
  } catch {
    throw new Error(`η σκακιέρα δείχνει «${(await board().getAttribute('aria-label').catch(() => null)) ?? '—'}», όχι «${fen}»`);
  }
}

/** the White players in the game list rows of the active window */
const listWhites = () => page.evaluate(() => [...document.querySelectorAll('section.window.active .gl-row')].map((r) => r.children[1]?.textContent ?? ''));

/** the list displays these White players (in this order, or any order when `anyOrder` is set) */
async function waitWhites(want, anyOrder = false) {
  const norm = (a) => JSON.stringify(anyOrder ? [...a].sort() : a);
  try {
    await page.waitForFunction(
      ([w, any]) => {
        const got = [...document.querySelectorAll('section.window.active .gl-row')].map((r) => r.children[1]?.textContent ?? '');
        return JSON.stringify(any ? got.sort() : got) === w;
      },
      [norm(want), anyOrder],
    );
  } catch {
    throw new Error(`η λίστα δείχνει [${(await listWhites()).join(' | ')}], όχι [${want.join(' | ')}]`);
  }
}

/** drag a piece (White at the bottom; viewBox 0 0 8 8) */
async function drag(from, to) {
  const box = await board().boundingBox();
  const at = (sq) => ({ x: box.x + ('abcdefgh'.indexOf(sq[0]) + 0.5) * (box.width / 8), y: box.y + (8.5 - Number(sq[1])) * (box.height / 8) });
  const a = at(from);
  const b = at(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
}

/** two-click move: piece and destination square */
async function clickMove(from, to) {
  const box = await board().boundingBox();
  for (const sq of [from, to]) await page.mouse.click(box.x + ('abcdefgh'.indexOf(sq[0]) + 0.5) * (box.width / 8), box.y + (8.5 - Number(sq[1])) * (box.height / 8));
}

/** send keystrokes to window (not to a hidden list that retained focus) */
async function keys(...list) {
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  for (const k of list) await page.keyboard.press(k);
}

/** whether the game tab shows "• " for unsaved changes */
async function waitDirty(dirty) {
  await page.waitForFunction((d) => (document.querySelector('.tab.active .tab-title')?.textContent ?? '').startsWith('• ') === d, dirty);
}

const isGamePut = (dbId, gid) => (r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/db/${dbId}/game/${gid}`);

// ---------------------------------------------------------------------------

async function main() {
  console.log(`KnightBase e2e (προσωρινός φάκελος ${home})`);
  if (!fs.existsSync(path.join(root, 'dist', 'web', 'index.html'))) throw new Error('λείπει το dist/web: τρέξε πρώτα `npx vite build` (το `npm run e2e` το κάνει μόνο του)');
  const version = await startServer();
  // tabs instead of windows, no onboarding wizard / "Welcome", no piece animations, and no Lichess
  await ok('PUT', '/api/settings', {
    language: 'el',
    animationMs: 0,
    onlineLookups: false,
    watchLive: false,
    updateCheck: false,
    ui: { windows: 'tabs', guide: { off: true }, library: { welcomeOff: true }, releaseNotesOff: true },
  });
  const launched = await launchBrowser();
  browser = launched.browser;
  console.log(`  server ${version.version} στη ${base} · ${launched.name} ${browser.version()}`);
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  page = await context.newPage();
  page.setDefaultTimeout(5000);
  // console "Failed to load resource" messages are caught with their URL by the response checker
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(`κονσόλα: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`σελίδα: ${e.message}`));
  // exception: 410 on list rows invalidated by a save (the list gets a new key and reloads)
  page.on('response', (r) => {
    const url = r.url().replace(base, '');
    if (r.status() >= 400 && !(r.status() === 410 && /^\/api\/db\/[^/]+\/rows\?/.test(url))) errors.push(`${r.status()} ${r.request().method()} ${url}`);
  });

  const pgnFile = path.join(docs, `${DB_NAME}.pgn`);
  fs.writeFileSync(pgnFile, PGN, 'utf8');
  let dbId = '';
  let gid = 0;
  const pgnOf = async () => (await ok('GET', `/api/db/${dbId}/game/${gid}`)).pgn;
  const openGame = async () => {
    await win().locator('.gl-row').filter({ hasText: 'Kasparov, Garry' }).filter({ hasText: '1-0' }).dblclick();
    await page.locator('.tab.active', { hasText: 'Kasparov – Karpov' }).waitFor();
    await waitFen(FEN.start);
  };

  await check('Εισαγωγή PGN: η βάση φαίνεται στη Βιβλιοθήκη χωρίς ανανέωση', async () => {
    await page.goto(base + '/');
    await win().getByRole('button', { name: 'Νέα βάση' }).waitFor();
    dbId = (await ok('POST', '/api/library/open', { path: pgnFile })).opened[0].entry.id;
    await waitJobs(dbId);
    await win().locator('.db-card').filter({ hasText: DB_NAME }).filter({ hasText: '4 παρτίδες' }).waitFor();
    const v = await ok('POST', `/api/db/${dbId}/view`, {});
    const rows = await ok('GET', `/api/db/${dbId}/rows?key=${encodeURIComponent(v.key)}&offset=0&limit=10`);
    gid = rows.rows.find((r) => r.white === 'Kasparov, Garry').id;
  });

  await check('Άνοιγμα βάσης: λίστα, ελληνικά ονόματα, ταξινόμηση', async () => {
    await win().locator('.db-card').filter({ hasText: DB_NAME }).getByRole('button', { name: 'Άνοιγμα' }).click();
    await page.locator('.tab.active', { hasText: DB_NAME }).waitFor();
    await waitWhites(['Kasparov, Garry', 'Karpov, Anatoly', 'Μπανίκας, Χρήστος', 'Anand, Viswanathan']);
    const head = win().locator('.gl-head .gl-cell', { hasText: 'Λευκά' });
    await head.click();
    await waitWhites(['Anand, Viswanathan', 'Karpov, Anatoly', 'Kasparov, Garry', 'Μπανίκας, Χρήστος']);
    await head.click();
    await waitWhites(['Μπανίκας, Χρήστος', 'Kasparov, Garry', 'Karpov, Anatoly', 'Anand, Viswanathan']);
  });

  await check('Άνοιγμα παρτίδας: σημειογραφία, βελάκια, επιλογή βαριάντας', async () => {
    await openGame();
    const notation = win().locator('.notation');
    await notation.locator('.variation', { hasText: '2.f4' }).waitFor();
    await notation.locator('.comment', { hasText: 'σχόλιο' }).waitFor();
    await notation.locator('.nag', { hasText: '!' }).waitFor();
    await keys('ArrowRight', 'ArrowRight');
    await waitFen(FEN.e4e5);
    // → at a branch: selection popup, ↓ to the variation, Enter
    await keys('ArrowRight');
    await win().getByRole('listbox', { name: 'Επιλογή βαριάντας' }).waitFor();
    await keys('ArrowDown', 'Enter');
    await waitFen(FEN.f4);
    await notation.locator('.move.current', { hasText: '2.f4' }).waitFor();
    await keys('ArrowRight');
    await waitFen(FEN.exf4);
    // ↑ / ↓: visual navigation to the move directly above / below in the notation (Home / End for start / end)
    await keys('ArrowUp');
    await waitFen(FEN.nf3);
    await keys('ArrowUp');
    await waitFen(FEN.nf3);
    await keys('ArrowDown');
    await waitFen(FEN.exf4);
    await keys('ArrowLeft');
    await waitFen(FEN.f4);
    await keys('ArrowDown');
    await waitFen(FEN.nc6);
    await keys('ArrowDown');
    await waitFen(FEN.nc6);
    await keys('ArrowUp');
    await waitFen(FEN.f4);
    await keys('Home');
    await waitFen(FEN.start);
    await keys('End');
    await waitFen(FEN.end);
  });

  await check('Κίνηση στη σκακιέρα (σύρσιμο και κλικ) και Ctrl+S', async () => {
    await drag('b5', 'a4');
    await waitFen(FEN.ba4);
    await waitDirty(true);
    await clickMove('g8', 'f6');
    await waitFen(FEN.nf6);
    const saved = page.waitForResponse(isGamePut(dbId, gid));
    await keys('Control+s');
    assert((await saved).status() === 200, 'η αποθήκευση απέτυχε');
    await waitDirty(false);
    const pgn = await pgnOf();
    assert(pgn.includes('4. Ba4 Nf6') && pgn.includes('(2. f4 exf4)') && pgn.includes('{σχόλιο}'), `στο PGN λείπει η κίνηση, η βαριάντα ή το σχόλιο:\n${pgn}`);
  });

  await check('Κλείσιμο παρτίδας με αλλαγές: «Αποθήκευση;» Άκυρο / Όχι / Ναι', async () => {
    const prompt = win().getByRole('dialog', { name: 'Παρτίδα' });
    await drag('b1', 'c3');
    await waitFen(FEN.nc3);
    await waitDirty(true);
    await tabClose().click();
    await prompt.filter({ hasText: 'Αποθήκευση;' }).waitFor();
    // Cancel: the game stays open with its unsaved change
    await prompt.getByRole('button', { name: 'Άκυρο' }).click();
    await prompt.waitFor({ state: 'detached' });
    await waitFen(FEN.nc3);
    await waitDirty(true);
    // No: closes without saving
    await tabClose().click();
    await prompt.getByRole('button', { name: 'Όχι' }).click();
    await page.locator('.tab', { hasText: 'Kasparov – Karpov' }).waitFor({ state: 'detached' });
    assert(!(await pgnOf()).includes('Nc3'), 'το «Όχι» αποθήκευσε την παρτίδα');
    // Yes: saves and closes
    await page.locator('.tab.active', { hasText: DB_NAME }).waitFor();
    await openGame();
    await keys('End');
    await waitFen(FEN.nf6);
    await drag('b1', 'c3');
    await waitFen(FEN.nc3);
    await tabClose().click();
    const saved = page.waitForResponse(isGamePut(dbId, gid));
    await prompt.getByRole('button', { name: 'Ναι' }).click();
    assert((await saved).status() === 200, 'η αποθήκευση απέτυχε');
    await page.locator('.tab', { hasText: 'Kasparov – Karpov' }).waitFor({ state: 'detached' });
    assert((await pgnOf()).includes('4. Ba4 Nf6 5. Nc3'), 'το «Ναι» δεν αποθήκευσε την κίνηση');
  });

  await check('Γρήγορη αναζήτηση: παίκτης και θέση (FEN)', async () => {
    await page.locator('[data-guide="tab-library"]').click();
    const q = win().getByRole('textbox', { name: 'Αναζήτηση παρτίδων (παίκτης ή θέση)' });
    await q.fill('Karpov');
    await win().getByRole('option', { name: /Karpov, Anatoly/ }).waitFor();
    await q.press('Enter');
    await page.locator('.tab.active', { hasText: DB_NAME }).waitFor();
    await win().getByText('Παίκτης: Karpov, Anatoly').waitFor();
    await waitWhites(['Kasparov, Garry', 'Karpov, Anatoly'], true);
    await page.locator('[data-guide="tab-library"]').click();
    await q.fill(FEN.e4e5);
    await win().getByRole('button', { name: /Παρτίδες με αυτή τη θέση/ }).click();
    await page.locator('.tab.active', { hasText: DB_NAME }).waitFor();
    await waitWhites(['Kasparov, Garry', 'Anand, Viswanathan'], true);
  });

  await check('Ρυθμίσεις: Εφαρμογή χωρίς αποθήκευση, Ακύρωση αλλαγών, Αποθήκευση', async () => {
    // a new game in another tab, to verify that "Apply" reaches it too
    await page.getByRole('button', { name: 'Νέα παρτίδα (Ctrl+N)' }).click();
    await waitFen(FEN.start);
    /** coordinates on the new game's board (16 or 0); then return to Settings */
    const waitCoords = async (n) => {
      await page.locator('.tab', { hasText: 'Νέα παρτίδα' }).click();
      try {
        await page.waitForFunction((want) => document.querySelectorAll('section.window.active svg.board text').length === want, n);
      } catch {
        throw new Error(`η σκακιέρα της παρτίδας έχει ${await win().locator('svg.board text').count()} συντεταγμένες, όχι ${n}`);
      }
      await page.locator('.tab', { hasText: 'Ρυθμίσεις' }).click();
    };
    await page.getByRole('button', { name: 'Ρυθμίσεις', exact: true }).click();
    const box = win().getByRole('checkbox', { name: 'Συντεταγμένες' });
    const status = (text) => win().locator('.settings-actions', { hasText: text }).waitFor();
    await waitCoords(16);
    await box.uncheck();
    await status('Υπάρχουν αλλαγές που δεν εφαρμόστηκαν');
    await win().getByRole('button', { name: 'Εφαρμογή' }).click();
    await status('Εφαρμόστηκαν χωρίς αποθήκευση');
    await waitCoords(0);
    assert((await ok('GET', '/api/settings')).showCoordinates === true, 'η «Εφαρμογή» αποθήκευσε τη ρύθμιση');
    await win().getByRole('button', { name: 'Ακύρωση αλλαγών' }).click();
    await status('Όλα αποθηκευμένα');
    await waitCoords(16);
    assert(await box.isChecked(), 'το κουτάκι δεν γύρισε πίσω');
    await box.uncheck();
    const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/api/settings'));
    await win().getByRole('button', { name: 'Αποθήκευση', exact: true }).click();
    assert((await saved).status() === 200, 'η αποθήκευση απέτυχε');
    await status('Όλα αποθηκευμένα');
    await waitCoords(0);
    assert((await ok('GET', '/api/settings')).showCoordinates === false, 'η «Αποθήκευση» δεν κράτησε τη ρύθμιση');
  });

  await check('8 παράθυρα μαζί: όλα ανοίγουν και παίρνουν τα γεγονότα', async () => {
    // until 28/11 each window held one SSE connection, and browsers allow up to 6 per origin: from the 6th window
    // onward every request hung forever (the window stayed stuck on "Ruru...")
    const extra = [];
    try {
      for (let i = 0; i < 7; i++) {
        const p = await context.newPage();
        p.setDefaultTimeout(8000);
        await p.goto(base + '/');
        extra.push(p);
      }
      const last = extra.at(-1);
      await last.getByRole('button', { name: 'Νέα βάση' }).waitFor();
      const name = 'e2e οκτώ παράθυρα';
      const file = path.join(docs, `${name}.pgn`);
      fs.writeFileSync(file, PGN, 'utf8');
      const id = (await ok('POST', '/api/library/open', { path: file })).opened[0].entry.id;
      await waitJobs(id);
      await last.locator('.db-card').filter({ hasText: name }).filter({ hasText: '4 παρτίδες' }).waitFor();
    } finally {
      for (const p of extra) await p.close();
    }
  });

  await check('Κανένα σφάλμα στην κονσόλα, στη σελίδα ή στον server', async () => {
    const serverErrors = serverErr
      .split(/\r?\n/)
      .filter((l) => l.trim() && !/ExperimentalWarning|--trace-warnings/.test(l));
    const all = [...errors, ...serverErrors.map((l) => `server: ${l}`)];
    assert(!all.length, all.slice(0, 10).join('\n'));
  });
}

async function stop() {
  await browser?.close().catch(() => {});
  if (server && server.exitCode === null) {
    server.kill();
    for (let i = 0; i < 50 && server.exitCode === null; i++) await sleep(100);
  }
  for (let i = 0; i < 20; i++) {
    try {
      fs.rmSync(home, { recursive: true, force: true });
      return;
    } catch {
      await sleep(250); // database files close shortly after the server exits
    }
  }
  console.log(`  (ο προσωρινός φάκελος δεν σβήστηκε: ${home})`);
}

const started = Date.now();
try {
  await main();
} catch (e) {
  results.push({ name: 'εκκίνηση', ok: false });
  console.log(`  ✗ ${e.message}`);
} finally {
  await stop();
}
const failed = results.filter((r) => !r.ok).length;
const secs = ((Date.now() - started) / 1000).toFixed(1);
console.log(failed ? `\n${failed} από ${results.length} έλεγχοι απέτυχαν (${secs} δευτ.)` : `\nΌλοι οι έλεγχοι πέρασαν (${results.length}, ${secs} δευτ.)`);
process.exit(failed ? 1 : 0);
