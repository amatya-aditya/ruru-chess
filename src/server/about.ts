/**
 * Version, project links, and update check.
 * Links come from package.json: `homepage` (website), `repository`
 * (e.g. "github:owner/knightbase", for releases), and `funding` (donation page, e.g. Ko-fi).
 * Missing entries are hidden in the app. The check only queries the GitHub API
 * (`releases/latest`) and caches the response for 6 hours.
 *
 * One-click update (since 3.2.1): the installed app downloads the new release's
 * `Ruru-Chess-Setup.exe` (automatically in the background, unless disabled in Settings),
 * verifies it against the SHA-256 provided by GitHub, and on "Install now" runs it silently
 * (`/SILENT`); the app exits and the installer relaunches it when done. The portable build
 * downloads `Ruru-Chess-Portable.zip` directly in the browser. On macOS / Linux there is no
 * installer: "Download" serves the platform package (`Ruru-Chess-macOS-<arch>.dmg`,
 * `Ruru-Chess-Linux-<arch>.AppImage`), never the Windows zip.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeLang, type AppLang } from '../core/lang.ts';
import type { Router } from './http.ts';
import { HttpError } from './library.ts';
import { APP_ROOT } from './paths.ts';
import { appLocalDir } from './rename.ts';
import type { PackSource } from './books/scanpack.ts';
import { hasHostCap, openExternal, runInstaller, stageInstaller, type UpdateSplashMeta } from './window.ts';

interface PackageJson {
  version: string;
  homepage?: string;
  repository?: string | { url?: string };
  funding?: string | { url?: string } | Array<string | { url?: string }>;
}

const pkg = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8')) as PackageJson;
export const VERSION = pkg.version;
const STARTED = Date.now();

const https = (u: unknown): string | null => (typeof u === 'string' && /^https:\/\/\S+$/.test(u) ? u : null);
const urlOf = (x: unknown): unknown => (typeof x === 'string' ? x : (x as { url?: string } | undefined)?.url);

/** "owner/repo" from "github:owner/repo", "owner/repo", or https://github.com/owner/repo(.git) */
function githubRepo(r: unknown): string | null {
  const s = String(urlOf(r) ?? '').trim();
  const m = /^(?:github:|(?:git\+)?https:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(s);
  return m ? `${m[1]}/${m[2]}` : null;
}

const REPO = githubRepo(pkg.repository);

export const LINKS = {
  site: https(pkg.homepage),
  support: https(urlOf(Array.isArray(pkg.funding) ? pkg.funding[0] : pkg.funding)),
  repo: REPO ? `https://github.com/${REPO}` : null,
  releases: REPO ? `https://github.com/${REPO}/releases/latest` : null,
  /** video tutorials channel (noted in Releases) */
  youtube: 'https://www.youtube.com/@RuruChess',
};

export interface UpdateInfo {
  current: string;
  latest: string | null;
  newer: boolean;
  url: string | null;
  checkedAt: number;
  /** release installer (for the installed app's "Update" button) */
  setup?: PackSource | null;
  /** platform standalone package: zip (Windows), .dmg (macOS), AppImage (Linux); downloaded directly in the browser */
  portable?: string | null;
  /** installed via installer (uninstaller exists next to Ruru.exe), not portable */
  installed?: boolean;
}

/** Installed (uninstaller next to Ruru.exe, in the same directory as src/ and electron/) or portable. */
const INSTALLED = fs.existsSync(path.join(APP_ROOT, 'unins000.exe'));
const SETUP_NAME = 'Ruru-Chess-Setup.exe';
/** For testing: alternate URL instead of `releases/latest` (also allows assets from another origin). */
const UPDATE_API = process.env.KNIGHTBASE_UPDATE_API;

interface ReleaseAsset {
  name?: string;
  size?: number;
  digest?: string;
  browser_download_url?: string;
}

/** Standalone package per OS (matching names in scripts/make-release*.mjs), or null if absent. */
function portableName(platform: string, arch: string): string | null {
  if (platform === 'win32') return 'Ruru-Chess-Portable.zip';
  if (arch !== 'arm64' && arch !== 'x64') return null;
  if (platform === 'darwin') return `Ruru-Chess-macOS-${arch}.dmg`;
  if (platform === 'linux') return `Ruru-Chess-Linux-${arch}.AppImage`;
  return null;
}

/**
 * The installer (with size and SHA-256, Windows only) and the platform's standalone package,
 * only if their URL starts with `prefix`. The installer is only for "X.Y.Z" versions (tag vX.Y.Z):
 * Electron derives the executable filename from those.
 */
export function releaseFiles(
  assets: unknown,
  prefix: string,
  version: string | null,
  platform: string = process.platform,
  arch: string = process.arch,
): { setup: PackSource | null; portable: string | null } {
  const list = (Array.isArray(assets) ? assets : []) as ReleaseAsset[];
  const find = (name: string) => list.find((a) => a.name === name && typeof a.browser_download_url === 'string' && a.browser_download_url.startsWith(prefix));
  const s = platform === 'win32' && /^\d+\.\d+\.\d+$/.test(version ?? '') ? find(SETUP_NAME) : undefined;
  const sha = /^sha256:([a-f0-9]{64})$/i.exec(s?.digest ?? '')?.[1];
  const portable = portableName(platform, arch);
  return {
    setup: s && sha && s.size ? { url: s.browser_download_url!, bytes: s.size, sha256: sha.toLowerCase() } : null,
    portable: portable ? (find(portable)?.browser_download_url ?? null) : null,
  };
}

/** 0.10.0 > 0.9.3 (three numeric parts only) */
export function newer(a: string, b: string): boolean {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
}

let cached: UpdateInfo | null = null;

export async function checkUpdate(force = false): Promise<UpdateInfo> {
  const none: UpdateInfo = { current: VERSION, latest: null, newer: false, url: null, checkedAt: Date.now() };
  if (!REPO) return none;
  if (!force && cached && Date.now() - cached.checkedAt < 6 * 3600_000) return cached;
  const r = await fetch(UPDATE_API || `https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': `RuruChess/${VERSION}` },
    signal: AbortSignal.timeout(10_000),
  });
  // 404: no release exists yet
  if (r.status === 404) return (cached = none);
  if (!r.ok) throw new HttpError(502, `GitHub: ${r.status}`);
  const rel = (await r.json()) as { tag_name?: string; html_url?: string; assets?: unknown };
  const latest = String(rel.tag_name ?? '').replace(/^v/i, '') || null;
  const files = releaseFiles(rel.assets, UPDATE_API ? '' : `https://github.com/${REPO}/releases/download/`, latest);
  cached = { current: VERSION, latest, newer: !!latest && newer(latest, VERSION), url: https(rel.html_url) ?? LINKS.releases, checkedAt: Date.now(), ...files, installed: INSTALLED };
  return cached;
}

/** Opens only project links in the default browser (not arbitrary URLs). */
function openLink(url: string): void {
  const ok =
    Object.values(LINKS).includes(url) ||
    (REPO !== null && url.startsWith(`https://github.com/${REPO}/`)) ||
    // lesson sources and their license
    /^https:\/\/en\.wikipedia\.org\/w\/index\.php\?title=[\w%().,'-]+&oldid=\d+$/.test(url) ||
    url === 'https://creativecommons.org/licenses/by-sa/4.0/' ||
    // download page for the reference database (Lumbra's Gigabase)
    url === 'https://lumbrasgigabase.com/en/download-area-en/#pgn';
  if (!ok || !https(url)) throw new HttpError(400, 'Μη αποδεκτός σύνδεσμος');
  openExternal(url);
}

/** Instant install under Electron with branded Ruru WPF splash (0 Inno Setup window; splash relaunches Ruru.exe). */
export const INSTALL_NOW_ARGS = ['/VERYSILENT', '/CLOSEAPPLICATIONS', '/SUPPRESSMSGBOXES', '/NORESTART', '/NORELAUNCH'];
/** Fallback for older Electron hosts without `update-splash` capability or plain browser launches. */
export const INSTALL_NOW_FALLBACK_ARGS = ['/SILENT', '/CLOSEAPPLICATIONS', '/SUPPRESSMSGBOXES', '/NORESTART'];
/** 100% silent install when user closes the app (no splash, no relaunch). */
export const INSTALL_ON_CLOSE_ARGS = ['/VERYSILENT', '/CLOSEAPPLICATIONS', '/SUPPRESSMSGBOXES', '/NORESTART', '/NORELAUNCH'];

const SPLASH_LABELS: Record<AppLang, UpdateSplashMeta['labels']> = {
  en: {
    title: 'Updating Ruru Chess',
    preparing: 'Preparing update...',
    installing: 'Installing update...',
    finishing: 'Finishing installation...',
    launching: 'Starting Ruru Chess...',
    error: 'The update could not be completed.',
    close: 'Close',
  },
  el: {
    title: 'Ενημέρωση Ruru Chess',
    preparing: 'Προετοιμασία ενημέρωσης...',
    installing: 'Εγκατάσταση ενημέρωσης...',
    finishing: 'Ολοκλήρωση εγκατάστασης...',
    launching: 'Εκκίνηση Ruru Chess...',
    error: 'Η ενημέρωση δεν ολοκληρώθηκε.',
    close: 'Κλείσιμο',
  },
  fr: {
    title: 'Mise à jour de Ruru Chess',
    preparing: 'Préparation de la mise à jour...',
    installing: 'Installation de la mise à jour...',
    finishing: 'Finalisation de l’installation...',
    launching: 'Démarrage de Ruru Chess...',
    error: 'La mise à jour n’a pas pu être terminée.',
    close: 'Fermer',
  },
  de: {
    title: 'Ruru Chess wird aktualisiert',
    preparing: 'Update wird vorbereitet...',
    installing: 'Update wird installiert...',
    finishing: 'Installation wird abgeschlossen...',
    launching: 'Ruru Chess wird gestartet...',
    error: 'Das Update konnte nicht abgeschlossen werden.',
    close: 'Schließen',
  },
  es: {
    title: 'Actualizando Ruru Chess',
    preparing: 'Preparando actualización...',
    installing: 'Instalando actualización...',
    finishing: 'Finalizando instalación...',
    launching: 'Iniciando Ruru Chess...',
    error: 'No se pudo completar la actualización.',
    close: 'Cerrar',
  },
  ru: {
    title: 'Обновление Ruru Chess',
    preparing: 'Подготовка обновления...',
    installing: 'Установка обновления...',
    finishing: 'Завершение установки...',
    launching: 'Запуск Ruru Chess...',
    error: 'Не удалось завершить обновление.',
    close: 'Закрыть',
  },
  uk: {
    title: 'Оновлення Ruru Chess',
    preparing: 'Підготовка оновлення...',
    installing: 'Встановлення оновлення...',
    finishing: 'Завершення встановлення...',
    launching: 'Запуск Ruru Chess...',
    error: 'Не вдалося завершити оновлення.',
    close: 'Закрити',
  },
  tr: {
    title: 'Ruru Chess güncelleniyor',
    preparing: 'Güncelleme hazırlanıyor...',
    installing: 'Güncelleme yükleniyor...',
    finishing: 'Kurulum tamamlanıyor...',
    launching: 'Ruru Chess başlatılıyor...',
    error: 'Güncelleme tamamlanamadı.',
    close: 'Kapat',
  },
  uz: {
    title: 'Ruru Chess yangilanmoqda',
    preparing: 'Yangilanish tayyorlanmoqda...',
    installing: 'Yangilanish o\'rnatilmoqda...',
    finishing: 'O\'rnatish yakunlanmoqda...',
    launching: 'Ruru Chess ishga tushmoqda...',
    error: 'Yangilanishni yakunlab bo\'lmadi.',
    close: 'Yopish',
  },
  zh: {
    title: '正在更新 Ruru Chess',
    preparing: '正在准备更新...',
    installing: '正在安装更新...',
    finishing: '正在完成安装...',
    launching: '正在启动 Ruru Chess...',
    error: '无法完成更新。',
    close: '关闭',
  },
};

export function updateSplashLabels(lang: AppLang, version: string): UpdateSplashMeta {
  const code = normalizeLang(lang, 'en');
  return { version, labels: { ...SPLASH_LABELS[code] } };
}

export interface UpdateState {
  /** downloading -> ready (downloaded, verified) -> starting (installer running) */
  status: 'downloading' | 'ready' | 'starting' | 'error';
  version: string;
  got: number;
  total: number;
  error?: string;
  /** verified installer is armed on the Electron host for silent install on app close */
  stagedOnClose?: boolean;
}

function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('error', reject)
      .on('data', (c) => h.update(c))
      .on('end', () => resolve(h.digest('hex')));
  });
}

/** `busy`: a task is running (e.g. import); installation waits because the server will not shut down mid-task. */
export function registerAbout(
  r: Router,
  busy: () => boolean = () => false,
  autoUpdateEnabled: () => boolean = () => true,
  getLang: () => AppLang = () => 'en',
): { syncStagedUpdate: () => void } {
  const downloads = path.join(appLocalDir(), '_downloads');
  const setupFile = (version: string) => path.join(downloads, `Ruru-Chess-Setup-${version}.exe`);
  // installers no longer needed (for the just-installed or older version); newer ones are kept, and partial downloads resume
  try {
    for (const f of fs.readdirSync(downloads)) {
      const m = /^Ruru-Chess-Setup(?:-(\d+\.\d+\.\d+))?\.exe(?:\.part)?$/.exec(f);
      if (m && (!m[1] || !newer(m[1], VERSION))) fs.rmSync(path.join(downloads, f), { force: true });
    }
  } catch {
    // folder does not exist yet
  }
  let state: UpdateState | null = null;
  /** user clicked "Update": installation starts as soon as the download finishes */
  let installAfter = false;
  const emit = () => r.broadcast('update', state);

  const applyStage = (st: UpdateState) => {
    if (autoUpdateEnabled()) {
      st.stagedOnClose = stageInstaller(setupFile(st.version), INSTALL_ON_CLOSE_ARGS);
    } else {
      stageInstaller(null);
      st.stagedOnClose = false;
    }
  };

  const launch = (st: UpdateState) => {
    if (busy()) {
      // keep the installer on disk: the next "Update" click finds it immediately
      st.status = 'error';
      st.error = 'Τρέχει μια εργασία (π.χ. εισαγωγή). Πάτα «Ενημέρωση» όταν τελειώσει.';
    } else {
      st.status = 'starting';
      st.stagedOnClose = false;
      if (hasHostCap('update-splash')) {
        runInstaller(setupFile(st.version), INSTALL_NOW_ARGS, updateSplashLabels(getLang(), st.version));
      } else {
        runInstaller(setupFile(st.version), INSTALL_NOW_FALLBACK_ARGS);
      }
    }
    emit();
  };

  /** Download and verify the new release installer (once; if a valid one already exists, ready immediately). */
  const download = (): UpdateState => {
    const setup = INSTALLED && cached?.newer && cached.latest ? cached.setup : null;
    const version = cached?.latest;
    if (!setup || !version) throw new HttpError(409, 'Δεν υπάρχει ενημέρωση για εγκατάσταση');
    if (state && state.version === version && state.status !== 'error') return state;
    const st: UpdateState = { status: 'downloading', version, got: 0, total: setup.bytes };
    state = st;
    let last = 0;
    void (async () => {
      const file = setupFile(version);
      try {
        if (!(fs.existsSync(file) && (await sha256(file)) === setup.sha256)) {
          // placed here rather than at the top: downloads.ts reads VERSION from this file
          const { download: get } = await import('./downloads.ts');
          fs.mkdirSync(downloads, { recursive: true });
          await get(setup.url, file, new AbortController().signal, (got, total) => {
            st.got = got;
            st.total = total || setup.bytes;
            if (Date.now() - last > 400) {
              last = Date.now();
              emit();
            }
          });
          if ((await sha256(file)) !== setup.sha256) {
            fs.rmSync(file, { force: true });
            throw new Error('Το αρχείο που κατέβηκε δεν είναι το σωστό (έλεγχος SHA-256). Πάτα ξανά «Ενημέρωση».');
          }
        }
        st.status = 'ready';
        st.got = st.total;
        if (installAfter) {
          installAfter = false;
          launch(st);
        } else {
          applyStage(st);
          emit();
        }
      } catch (e) {
        const msg = (e as Error).message;
        installAfter = false;
        st.status = 'error';
        st.error = msg === 'fetch failed' ? 'Δεν έγινε η λήψη: έλεγξε τη σύνδεση στο internet και πάτα ξανά «Ενημέρωση».' : msg;
        emit();
      }
    })();
    emit();
    return st;
  };

  const syncStagedUpdate = () => {
    if (state?.status !== 'ready') return;
    applyStage(state);
    emit();
  };

  r.get('/api/update/state', () => state);
  // automatic download (triggered by the notification, unless disabled in Settings)
  r.post('/api/update/download', () => download());
  // "Update" / "Install now": run immediately if downloaded, otherwise once download finishes
  r.post('/api/update/install', () => {
    if (state?.status === 'ready' && state.version === cached?.latest) {
      launch(state);
      return state;
    }
    if (state?.status === 'starting') return state;
    installAfter = true;
    return download();
  });
  // root / started: for scripts/open-dev.mjs (is this folder's code running, and did it start after the latest change?)
  r.get('/api/version', () => ({ name: 'KnightBase', version: VERSION, node: process.versions.node, pid: process.pid, root: APP_ROOT, started: STARTED, links: LINKS }));
  r.get('/api/update', (req) => checkUpdate(req.query.get('force') === '1'));
  r.post('/api/open-link', (req) => {
    openLink(String(req.body?.url ?? ''));
    return { ok: true };
  });
  return { syncStagedUpdate };
}
