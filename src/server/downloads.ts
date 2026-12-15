/**
 * Downloadable reference databases (e.g. on fresh install): Lumbra's Gigabase from the official
 * website (CC BY-NC 4.0, © Michael Jansen, lumbrasgigabase.com). Resumable download into '.part'
 * with SSE 'download' progress, then imported; the .7z is deleted once import succeeds and the new
 * database becomes the reference database (unless a larger one already exists).
 * The installer writes `preset.json` ({"engine": "stockfish"}): engine download then starts
 * automatically on first launch. The database is not bundled with the app (CC BY-NC): only linked.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { APP_DIR, readPreset } from './paths.ts';
import type { Router } from './http.ts';
import { HttpError, type EngineConfig, type Library } from './library.ts';
import { addEngine, probeEngine } from './analysis.ts';
import { NOT_PROGRAM } from './engine.ts';
import { VERSION } from './about.ts';
import { listArchive, sevenZipPath } from './db/importer.ts';

export interface RefOption {
  id: string;
  name: string;
  note: string;
  file: string;
  url: string;
  /** download size */
  bytes: number;
  /** required free space (download + import + indexes) */
  needGB: number;
  /** approximate disk space after import */
  finalGB: number;
}

export const REFERENCE_OPTIONS: RefOption[] = [
  {
    id: 'lumbras-elite',
    name: "Lumbra's Gigabase OTB Elite",
    note: 'παρτίδες όπου και οι δύο παίκτες έχουν Elo 2400+',
    file: 'LumbrasGigabase_OTB_ELO2400.7z',
    url: 'https://lumbrasgigabase.com/download/otb-elite-elo-2400-2/?wpdmdl=10663',
    bytes: 205_801_819,
    needGB: 3,
    finalGB: 1.5,
  },
  {
    id: 'lumbras-complete',
    name: "Lumbra's Gigabase OTB Complete",
    note: 'όλες οι παρτίδες OTB, ~12,3 εκατ.',
    file: 'LumbrasGigabase_OTB_Complete.7z',
    url: 'https://lumbrasgigabase.com/download/otb-complete/?wpdmdl=9964',
    bytes: 2_523_311_468,
    needGB: 16,
    finalGB: 9.5,
  },
];

interface DownloadState {
  id: string;
  status: 'downloading' | 'importing' | 'error' | 'cancelled';
  got: number;
  total: number;
  error?: string;
  abort: AbortController;
}

const UA = `RuruChess/${VERSION} (local chess app)`;

/** Downloads to '.part' with Range resume if a partial file exists; aborts after 60s with no data. */
export async function download(url: string, file: string, signal: AbortSignal, progress: (got: number, total: number) => void): Promise<void> {
  const part = `${file}.part`;
  let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
  const stall = new AbortController();
  let timer = setTimeout(() => stall.abort(), 60_000);
  const both = AbortSignal.any([signal, stall.signal]);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, ...(have ? { Range: `bytes=${have}-` } : {}) }, signal: both });
    if (res.status === 200) have = 0;
    else if (res.status !== 206) throw new Error(`Ο διακομιστής απάντησε ${res.status}`);
    if (!res.body) throw new Error('Κενή απάντηση');
    // received HTML page instead of archive (e.g. site changed its download flow): avoid saving garbage as .7z
    if (/text\/html/i.test(res.headers.get('content-type') ?? '')) throw new Error('Ο ιστότοπος έστειλε σελίδα αντί για αρχείο (άλλαξε ο τρόπος λήψης)');
    const total = have + Number(res.headers.get('content-length') ?? 0);
    const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' });
    let got = have;
    try {
      for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
        clearTimeout(timer);
        timer = setTimeout(() => stall.abort(), 60_000);
        got += chunk.length;
        if (!out.write(chunk)) await once(out, 'drain');
        progress(got, total);
      }
    } finally {
      await new Promise((r) => out.end(r));
    }
    if (total && got < total) throw new Error('Η λήψη έμεινε μισή — δοκίμασε ξανά (θα συνεχίσει από εκεί που σταμάτησε)');
    fs.renameSync(part, file);
  } catch (e) {
    if (stall.signal.aborted && !signal.aborted) throw new Error('Δεν ήρθαν δεδομένα για 60 δευτ. — δοκίμασε ξανά (θα συνεχίσει από εκεί που σταμάτησε)');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

interface EngineDownload {
  status: 'downloading' | 'installing' | 'done' | 'error';
  got: number;
  total: number;
  name?: string;
  /** latest version was already installed */
  upToDate?: boolean;
  error?: string;
}

const STOCKFISH_ID = 'stockfish';

const WIN_X64 = ['windows-x86-64-universal.zip', 'windows-x86-64-bmi2.zip', 'windows-x86-64-avx2.zip', 'windows-x86-64-sse41-popcnt.zip', 'windows-x86-64.zip'];

/** Stockfish archive suffixes per OS-arch, in preference order (the filename suffix after '-'). */
const STOCKFISH_ORDER: Record<string, string[]> = {
  'win32-x64': WIN_X64,
  // Windows on ARM also runs x64 binaries (via emulation) when no native ARM build exists
  'win32-arm64': ['windows-arm64-universal.zip', 'windows-armv8-dotprod.zip', 'windows-armv8.zip', ...WIN_X64],
  'linux-x64': ['linux-x86-64-universal.tar.gz', 'ubuntu-x86-64-bmi2.tar', 'ubuntu-x86-64-avx2.tar', 'ubuntu-x86-64-sse41-popcnt.tar', 'ubuntu-x86-64.tar'],
  'linux-arm64': ['linux-arm64-universal.tar.gz'],
  'linux-riscv64': ['linux-riscv64-universal.tar.gz'],
  'darwin-arm64': ['macos-universal.tar.gz', 'macos-m1-apple-silicon.tar'],
  'darwin-x64': ['macos-universal.tar.gz', 'macos-x86-64-bmi2.tar', 'macos-x86-64-avx2.tar', 'macos-x86-64-sse41-popcnt.tar', 'macos-x86-64.tar'],
};

/**
 * Release assets to try in order: 'universal' (from Stockfish 18, a single binary that auto-selects CPU
 * instructions) and, for older releases, BMI2 → AVX2 → SSE4.1 → baseline.
 */
export function stockfishAssets(names: string[], platform: NodeJS.Platform = process.platform, arch: string = process.arch): string[] {
  return (STOCKFISH_ORDER[`${platform}-${arch}`] ?? []).flatMap((suffix) => names.filter((n) => n.endsWith(`-${suffix}`)));
}

const OS_NAMES: Partial<Record<NodeJS.Platform, string>> = { win32: 'Windows', linux: 'Linux', darwin: 'macOS' };

/** Latest release tag (e.g. 'sf_19') and matching assets for this machine, fetched from GitHub. */
async function stockfishRelease(): Promise<{ tag: string; assets: Array<{ name: string; url: string }> }> {
  const res = await fetch('https://api.github.com/repos/official-stockfish/Stockfish/releases/latest', { headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`Δεν βρέθηκε η τελευταία έκδοση του Stockfish (GitHub ${res.status})`);
  const rel = (await res.json()) as { tag_name: string; assets: Array<{ name: string; browser_download_url: string }> };
  const urls = new Map(rel.assets.map((a) => [a.name, a.browser_download_url]));
  const assets = stockfishAssets([...urls.keys()]).map((name) => ({ name, url: urls.get(name)! }));
  if (!assets.length) throw new Error(`Η έκδοση ${rel.tag_name} του Stockfish δεν έχει αρχείο για ${OS_NAMES[process.platform] ?? process.platform} ${process.arch}`);
  return { tag: rel.tag_name, assets };
}

/**
 * System `tar` binary. On Windows, explicitly uses Windows' built-in bsdtar (System32): a GNU tar on PATH
 * (e.g. from Git) treats 'C:' as a remote host.
 */
function tarCommand(): string {
  if (process.platform !== 'win32') return 'tar';
  const sys = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  return fs.existsSync(sys) ? sys : 'tar';
}

/** Extracts an engine archive: .zip via the bundled 7-Zip, .tar.gz / .tgz / .tar via system `tar`. */
export function extractArchive(archive: string, outDir: string): void {
  fs.mkdirSync(outDir, { recursive: true });
  if (/\.zip$/i.test(archive)) execFileSync(sevenZipPath(), ['x', '-y', `-o${outDir}`, archive], { stdio: 'ignore', windowsHide: true });
  else if (/\.(tar\.gz|tgz|tar)$/i.test(archive)) execFileSync(tarCommand(), ['-xf', archive, '-C', outDir], { stdio: 'ignore', windowsHide: true });
  else throw new Error(`Άγνωστη μορφή αρχείου: ${path.basename(archive)}`);
}

/**
 * Locates the Stockfish executable inside the extracted directory. Windows: the .exe matching the archive name or any
 * `stockfish*.exe`. Linux / macOS: archive name minus .tar.gz / .tgz / .tar, then plain `stockfish`, then
 * any `stockfish-…` / `stockfish_…` that is not text, source, or data (README, license, manpage, .nnue…).
 */
export function findStockfishBinary(dir: string, assetName: string, platform: NodeJS.Platform = process.platform): string | null {
  if (platform === 'win32') {
    const own = assetName.replace(/\.zip$/i, '.exe').toLowerCase();
    return findFile(dir, (n) => n.toLowerCase() === own) ?? findFile(dir, (n) => /^stockfish.*\.exe$/i.test(n));
  }
  const own = assetName.replace(/\.(tar\.gz|tgz|tar)$/i, '');
  return findFile(dir, (n) => n === own) ?? findFile(dir, (n) => n === 'stockfish') ?? findFile(dir, (n) => /^stockfish(?:[-_.].*)?$/i.test(n) && !NOT_PROGRAM.test(n));
}

/** Linux / macOS: sets execute permission; on macOS also clears the 'quarantine' attribute (best-effort, never fatal). */
export function makeExecutable(exe: string, platform: NodeJS.Platform = process.platform): void {
  if (platform === 'win32') return;
  fs.chmodSync(exe, 0o755);
  if (platform === 'darwin') {
    try {
      execFileSync('xattr', ['-dr', 'com.apple.quarantine', path.dirname(exe)], { stdio: 'ignore' });
    } catch {
      // no quarantine attribute or no xattr tool: nothing to do
    }
  }
}

/**
 * Installs an extracted engine binary: first probes it in-place (starts up, answers 'uci', returns a move) and only
 * if that passes copies its directory to `target` and registers the engine in settings. If the probe fails, neither
 * `target` nor settings are modified. (`target` is never the active engine's directory: in that case the version
 * is already installed and skipped.)
 */
export async function installEngineFolder(lib: Library, exe: string, target: string, opts: { id: string; makeDefault?: boolean }): Promise<EngineConfig> {
  const identity = await probeEngine(exe, [], { search: true });
  try {
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 3 });
    // copy the whole binary directory (includes GPL license and any supporting files)
    fs.cpSync(path.dirname(exe), target, { recursive: true });
    const dest = path.join(target, path.basename(exe));
    makeExecutable(dest);
    const { engine } = await addEngine(lib, dest, { ...opts, identity });
    return engine;
  } catch (e) {
    // partial copy (e.g. disk full): remove the new directory, settings still point to the previous engine
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 3 });
    throw e;
  }
}

function findFile(dir: string, match: (name: string) => boolean): string | null {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      const f = findFile(p, match);
      if (f) return f;
    } else if (match(e.name)) return p;
  }
  return null;
}

export function registerDownloads(r: Router, lib: Library): void {
  const states = new Map<string, DownloadState>();
  const dir = () => path.join(lib.settings.databasesDir, '_downloads');
  const pub = (s: DownloadState) => ({ id: s.id, status: s.status, got: s.got, total: s.total, error: s.error });
  const installed = (o: RefOption) =>
    lib.entries.find((e) => (e.source && path.basename(e.source.path).toLowerCase() === o.file.toLowerCase()) || e.name === path.basename(o.file, '.7z'));

  r.get('/api/reference/options', () => {
    let freeBytes: number | null = null;
    try {
      fs.mkdirSync(lib.settings.databasesDir, { recursive: true });
      const st = fs.statfsSync(lib.settings.databasesDir);
      freeBytes = st.bavail * st.bsize;
    } catch {
      freeBytes = null;
    }
    return {
      freeBytes,
      options: REFERENCE_OPTIONS.map((o) => {
        const s = states.get(o.id);
        return { ...o, installed: unfinished(o) ? null : (installed(o)?.id ?? null), state: s ? pub(s) : null };
      }),
    };
  });

  /** Complete archive containing PGNs (partial download or HTML page saved as .7z: 7-Zip cannot open it). */
  const goodArchive = async (file: string) => {
    try {
      return (await listArchive(file)).some((m) => /\.pgn$/i.test(m.name));
    } catch {
      return false;
    }
  };

  // ---------------------------------------------------------------------------
  // As of 11/2026 Lumbra's Gigabase can only be downloaded via browser (brief proof-of-work check on its page,
  // which we do not bypass). The user downloads the archive from the page; here we detect it in Downloads.
  const LOCAL_RX = /lumbra.*\.(7z|zip|pgn)$/i;
  const localFiles = () => {
    const out: Array<{ path: string; name: string; size: number; mtime: number; db: string | null; busy: boolean }> = [];
    for (const d of [path.join(os.homedir(), 'Downloads'), path.join(os.homedir(), 'OneDrive', 'Downloads')]) {
      let names: string[] = [];
      try {
        names = fs.readdirSync(d);
      } catch {
        continue;
      }
      for (const name of names) {
        if (!LOCAL_RX.test(name)) continue;
        const p = path.join(d, name);
        try {
          const st = fs.statSync(p);
          if (!st.isFile()) continue;
          const e = lib.entries.find((x) => x.source && path.resolve(x.source.path).toLowerCase() === p.toLowerCase());
          out.push({ path: p, name, size: st.size, mtime: st.mtimeMs, db: e?.id ?? null, busy: Boolean(e && lib.busy(e.id)) });
        } catch {
          // deleted in the meantime
        }
      }
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  };
  r.get('/api/reference/local', () => ({ files: localFiles() }));
  r.post('/api/reference/import', async (req) => {
    const f = localFiles().find((x) => x.path === String(req.body?.path ?? ''));
    if (!f) throw new HttpError(404, 'Δεν βρέθηκε το αρχείο στις Λήψεις');
    if (!/\.pgn$/i.test(f.name) && !(await goodArchive(f.path))) throw new HttpError(422, `Το «${f.name}» δεν ανοίγει (η λήψη έμεινε μισή;) — κατέβασέ το ξανά από τη σελίδα.`);
    const { entry } = lib.openFile(f.path);
    const ui = (lib.settings.ui as Record<string, unknown>) ?? {};
    lib.saveSettings({ ui: { ...ui, referenceDb: entry.id } });
    return { id: entry.id };
  });

  /** Imports the downloaded .7z and sets it as the reference database (the .7z is deleted only after a successful import). */
  const importRef = (o: RefOption, file: string) => {
    const { entry } = lib.openFile(file, { removeSource: true });
    const ui = (lib.settings.ui as Record<string, unknown>) ?? {};
    // never downgrade: if the current reference database is already the larger option, keep it
    const bigger = REFERENCE_OPTIONS.some((x) => x.bytes > o.bytes && ui.referenceDb && installed(x)?.id === ui.referenceDb);
    if (!bigger) lib.saveSettings({ ui: { ...ui, referenceDb: entry.id } });
  };

  /**
   * Interrupted reference database import: the .7z still exists (deleted only after successful import) alongside
   * a database from it, with no import running - Ruru closed mid-import. Remove the partial database and restart import.
   */
  const unfinished = (o: RefOption) => {
    const e = installed(o);
    return e && fs.existsSync(path.join(dir(), o.file)) && !lib.busy(e.id) && states.get(o.id)?.status !== 'downloading' ? e : undefined;
  };
  const resumeImport = (o: RefOption) => {
    const e = unfinished(o);
    if (!e) return false;
    lib.remove(e.id, true);
    importRef(o, path.join(dir(), o.file));
    states.set(o.id, { id: o.id, status: 'importing', got: o.bytes, total: o.bytes, abort: new AbortController() });
    r.broadcast('download', pub(states.get(o.id)!));
    return true;
  };

  const start = (o: RefOption) => {
    if ([...states.values()].some((s) => s.status === 'downloading')) throw new HttpError(409, 'Γίνεται ήδη μια λήψη');
    fs.mkdirSync(dir(), { recursive: true });
    const st = fs.statfsSync(dir());
    const free = st.bavail * st.bsize;
    if (free < o.needGB * 1e9) throw new HttpError(409, `Δεν υπάρχει αρκετός χώρος: χρειάζονται ~${o.needGB} GB ελεύθερα, υπάρχουν ${(free / 1e9).toFixed(1)} GB`);
    const s: DownloadState = { id: o.id, status: 'downloading', got: 0, total: o.bytes, abort: new AbortController() };
    states.set(o.id, s);
    let last = 0;
    const emit = () => r.broadcast('download', pub(s));
    const file = path.join(dir(), o.file);
    void (async () => {
      try {
        // complete archive already exists (import was incomplete or failed): skip re-downloading
        if (!fs.existsSync(file)) {
          await download(o.url, file, s.abort.signal, (got, total) => {
            s.got = got;
            s.total = total || o.bytes;
            if (Date.now() - last > 400) {
              last = Date.now();
              emit();
            }
          });
        }
        // import (background job with progress in Library) and set as reference database
        importRef(o, file);
        s.status = 'importing';
      } catch (e) {
        s.status = s.abort.signal.aborted ? 'cancelled' : 'error';
        s.error = (e as Error).message;
      }
      emit();
    })();
    emit();
    return pub(s);
  };

  // ---------------------------------------------------------------------------
  // Engine: latest Stockfish release (GPLv3) from official GitHub releases.
  // Try 'universal' first (or AVX2 on older releases); fall back to more compatible builds if it fails to run.
  // Installs into <databases>\engines\Stockfish\<version> with stable id 'stockfish' and becomes the
  // default engine; re-downloading updates the same engine entry.
  let engineState: EngineDownload | null = null;
  const installStockfish = () => {
    if (engineState && (engineState.status === 'downloading' || engineState.status === 'installing')) throw new HttpError(409, 'Γίνεται ήδη λήψη της μηχανής');
    const st: EngineDownload = { status: 'downloading', got: 0, total: 0 };
    engineState = st;
    let last = 0;
    const emit = () => r.broadcast('engineDownload', st);
    const base = path.join(lib.settings.databasesDir, 'engines', 'Stockfish');
    void (async () => {
      const tmp = path.join(base, '_tmp');
      try {
        let lastError: Error | null = null;
        const rel = await stockfishRelease();
        const target = path.join(base, rel.tag);
        const current = lib.settings.engines.find((e) => e.id === STOCKFISH_ID);
        const upToDate = Boolean(current && current.path.startsWith(target + path.sep) && fs.existsSync(current.path));
        if (current && upToDate) {
          if (lib.settings.defaultEngine !== STOCKFISH_ID) lib.saveSettings({ defaultEngine: STOCKFISH_ID });
          // installed before build metadata was tracked: backfill now (display only)
          if (!current.build) {
            const build = await probeEngine(current.path).then((i) => i.build, () => undefined);
            if (build) lib.saveSettings({ engines: lib.settings.engines.map((e) => (e.id === STOCKFISH_ID ? { ...e, build } : e)) });
          }
          st.name = current.name;
          st.upToDate = true;
        }
        for (const asset of upToDate ? [] : rel.assets) {
          st.status = 'downloading';
          const archive = path.join(dir(), asset.name);
          fs.mkdirSync(dir(), { recursive: true });
          await download(asset.url, archive, new AbortController().signal, (got, total) => {
            st.got = got;
            st.total = total;
            if (Date.now() - last > 400) {
              last = Date.now();
              emit();
            }
          });
          st.status = 'installing';
          emit();
          fs.rmSync(tmp, { recursive: true, force: true });
          extractArchive(archive, tmp);
          fs.rmSync(archive, { force: true });
          const exe = findStockfishBinary(tmp, asset.name);
          if (!exe) throw new Error('Δεν βρέθηκε το εκτελέσιμο του Stockfish μέσα στο αρχείο');
          // Linux / macOS: set execute permission (and clear quarantine) before probing in _tmp
          makeExecutable(exe);
          try {
            // probe in _tmp before touching the version directory or settings
            const engine = await installEngineFolder(lib, exe, target, { id: STOCKFISH_ID, makeDefault: true });
            st.name = engine.name;
            lastError = null;
            // older versions (those not currently running)
            for (const old of fs.readdirSync(base)) {
              if (old === rel.tag || old === '_tmp') continue;
              try {
                fs.rmSync(path.join(base, old), { recursive: true, force: true });
              } catch {
                // in use: keep for next cleanup
              }
            }
            break;
          } catch (e) {
            // unsupported on this CPU: try the next more compatible build (target and settings remain untouched)
            lastError = e as Error;
          }
        }
        if (lastError) throw new Error(`Το Stockfish δεν τρέχει σε αυτόν τον υπολογιστή (${lastError.message})`);
        st.status = 'done';
      } catch (e) {
        st.status = 'error';
        st.error = (e as Error).message;
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
      }
      emit();
    })();
    emit();
    return st;
  };
  r.get('/api/stockfish', () => ({ state: engineState, installed: lib.settings.engines.find((e) => e.id === STOCKFISH_ID) ?? null }));
  r.post('/api/stockfish/install', () => installStockfish());

  r.post('/api/reference/download', (req) => {
    const o = REFERENCE_OPTIONS.find((x) => x.id === req.body?.id);
    if (!o) throw new HttpError(404, 'Άγνωστη βάση');
    if (resumeImport(o)) return pub(states.get(o.id)!);
    return start(o);
  });

  // preset bundle: auto-download engine / database on first launch only (do not restart if cancelled)
  try {
    const preset = readPreset();
    const engineMarker = path.join(APP_DIR, 'preset-engine-started');
    if (preset.engine === 'stockfish' && !fs.existsSync(engineMarker) && !lib.settings.engines.some((e) => e.id === STOCKFISH_ID)) {
      setTimeout(() => {
        try {
          installStockfish();
          fs.mkdirSync(APP_DIR, { recursive: true });
          fs.writeFileSync(engineMarker, new Date().toISOString());
        } catch (e) {
          console.warn('Αυτόματη λήψη του Stockfish:', (e as Error).message);
        }
      }, 2000);
    }
    // reference database is no longer auto-downloaded (as of 11/2026 its site requires a browser): suggested in Welcome screen
  } catch {
    // automatic downloads should not block startup
  }

  // on startup: automatically resume any interrupted reference database import
  setTimeout(async () => {
    for (const o of REFERENCE_OPTIONS) {
      try {
        const file = path.join(dir(), o.file);
        if (fs.existsSync(file) && states.get(o.id)?.status !== 'downloading' && !(await goodArchive(file))) {
          fs.rmSync(file, { force: true });
          const half = installed(o);
          if (half && !lib.busy(half.id)) lib.remove(half.id, true);
          console.log(`Βάση αναφοράς «${o.name}»: το κατεβασμένο αρχείο ήταν χαλασμένο και σβήστηκε`);
          continue;
        }
        if (resumeImport(o)) console.log(`Βάση αναφοράς «${o.name}»: η εισαγωγή είχε μείνει στη μέση· ξαναρχίζει`);
      } catch (e) {
        console.warn('Συνέχεια εισαγωγής βάσης αναφοράς:', (e as Error).message);
      }
    }
  }, 2500);

  r.post('/api/reference/cancel', (req) => {
    states.get(String(req.body?.id))?.abort.abort();
    return { ok: true };
  });
}
