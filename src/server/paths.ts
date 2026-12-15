/** Ruru folders on the computer. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_SUBDIR, OLD_APP_SUBDIR, OLD_NAME, type XdgUserDir, appFolder, documentsDir, xdgUserDir } from './rename.ts';
import type { AppLang } from '../core/lang.ts';

const home = os.homedir();

/** Application directory: holds package.json and, from the installer, preset.json. */
export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Installer options for first launch: automatic downloads and language. */
export interface Preset {
  engine?: string;
  language?: AppLang;
}

export function readPreset(): Preset {
  try {
    return JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'preset.json'), 'utf8')) as Preset;
  } catch {
    return {};
  }
}

/** Legacy settings folder (%APPDATA%\SkakiBase, prior to Documents): migrated once to the new location. */
const LEGACY_APP_DIR = path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), OLD_NAME);

/** Database folder before the rename (Documents\SkakiBase, see rename.ts). */
const OLD_DATA_DIR = path.join(documentsDir(), OLD_NAME);

/** User databases (Documents\Ruru or, from an older version, Documents\KnightBase; the old Documents\SkakiBase while not yet renamed). */
export function defaultDatabasesDir(): string {
  const dir = appFolder(documentsDir());
  return !fs.existsSync(dir) && fs.existsSync(OLD_DATA_DIR) ? OLD_DATA_DIR : dir;
}

/**
 * Settings, database catalog, and training progress: <databases folder>\.knightbase.
 * Not in %APPDATA%: when the server starts inside a packaged app (MSIX, e.g. Claude),
 * Windows silently redirects %APPDATA% writes to a private package folder,
 * causing the shortcut-launched app to see a different database catalog.
 */
export const APP_DIR = (() => {
  const dir = defaultDatabasesDir();
  const old = !fs.existsSync(path.join(dir, APP_SUBDIR)) && fs.existsSync(path.join(dir, OLD_APP_SUBDIR));
  return path.join(dir, old ? OLD_APP_SUBDIR : APP_SUBDIR);
})();

/** One-time copy from the legacy folder if the new one does not yet have a database catalog. Windows only (legacy users). */
export function migrateAppDir(platform: NodeJS.Platform = process.platform): void {
  if (platform !== 'win32') return;
  if (fs.existsSync(path.join(APP_DIR, 'library.json')) || !fs.existsSync(path.join(LEGACY_APP_DIR, 'library.json'))) return;
  fs.mkdirSync(APP_DIR, { recursive: true });
  fs.cpSync(LEGACY_APP_DIR, APP_DIR, { recursive: true });
}

/**
 * After renaming the database folder: previously saved paths (catalog, databases folder,
 * engines, opening book) still point to Documents\SkakiBase\...; here they become Documents\KnightBase\...
 * (and .skakibase becomes .knightbase). Traverses all strings in a JSON object.
 */
export function relocateLegacy<T>(value: T): { value: T; changed: boolean } {
  const to = defaultDatabasesDir();
  if (path.resolve(to).toLowerCase() === path.resolve(OLD_DATA_DIR).toLowerCase()) return { value, changed: false };
  const from = OLD_DATA_DIR.split(/[\\/]+/);
  let changed = false;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      const segs = v.split(/[\\/]+/);
      if (segs.length < from.length || !from.every((s, k) => segs[k].toLowerCase() === s.toLowerCase())) return v;
      const rest = segs.slice(from.length).filter(Boolean);
      if (rest[0]?.toLowerCase() === OLD_APP_SUBDIR) rest[0] = path.basename(APP_DIR);
      changed = true;
      return path.join(to, ...rest);
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  const out = walk(value) as T;
  return changed ? { value: out, changed } : { value, changed };
}

export function ensureDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Known folders for quick access in the "Open" dialog. Windows: includes OneDrive Desktop (also with
 * localized Greek name); Linux: xdg-user-dirs folders (e.g. `~/Λήψεις`), falling back to English defaults.
 */
export function quickFolders(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, userHome = os.homedir()): Array<{ name: string; path: string }> {
  const out: Array<{ name: string; path: string }> = [];
  const add = (name: string, p: string | undefined) => {
    if (p && fs.existsSync(p)) out.push({ name, path: p });
  };
  const first = (list: Array<string | undefined>) => list.find((p): p is string => p !== undefined && fs.existsSync(p));
  const xdg = (name: XdgUserDir, fallback: string) => first([platform === 'win32' || platform === 'darwin' ? undefined : xdgUserDir(name, env, userHome), path.join(userHome, fallback)]);
  const desktop =
    platform === 'win32' ? first([path.join(userHome, 'OneDrive', 'Υπολογιστής'), path.join(userHome, 'OneDrive', 'Desktop'), path.join(userHome, 'Desktop')]) : xdg('DESKTOP', 'Desktop');
  if (desktop) {
    add('Επιφάνεια εργασίας', desktop);
    for (const name of ['Σκακι', 'Σκάκι', 'Chess', 'Lumbras']) add(name, path.join(desktop, name));
  }
  add('Λήψεις', xdg('DOWNLOAD', 'Downloads'));
  add('Έγγραφα', xdg('DOCUMENTS', 'Documents'));
  add('Βάσεις Ruru', defaultDatabasesDir());
  return out;
}
