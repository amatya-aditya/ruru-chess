/**
 * Ruru Chess (3.0.0, formerly KnightBase): fresh install -> "Ruru" folders. Users who already have a "KnightBase"
 * folder keep it as-is without moving (multi-GB databases, catalog paths, shortcuts). Kept intentionally
 * under the old name: `.knightbase`, `.kbdb`, `X-KnightBase`, the `name` in /api/version (older versions
 * use it to detect the running server and avoid opening a second one on the same data), and `KNIGHTBASE_*` env vars.
 *
 * SkakiBase -> KnightBase rename (version 0.9.0). Legacy folders are renamed once at
 * server startup (boot.ts), before anything else is loaded:
 * - Documents\SkakiBase -> Documents\KnightBase (databases) and inside it .skakibase -> .knightbase (settings, catalog)
 * - %LOCALAPPDATA%\SkakiBase -> %LOCALAPPDATA%\KnightBase (window profiles)
 * On the same drive the rename is instant, without copying. If it fails (e.g. the old version is still
 * running with open files), the app continues with the legacy folders (paths.ts, browser.ts) and
 * retries on the next launch. Paths saved in the catalog and settings
 * are fixed on load (paths.ts -> relocateLegacy).
 * No side effects on import: tests also import this (via paths.ts).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const APP_NAME = 'Ruru';
export const PREV_NAME = 'KnightBase';
export const OLD_NAME = 'SkakiBase';
/** The settings folder inside the databases folder, and the legacy one. */
export const APP_SUBDIR = '.knightbase';
export const OLD_APP_SUBDIR = '.skakibase';

/** XDG environment variable: absolute path only (relative paths are ignored, per spec). */
const absolute = (p: string | undefined): string | undefined => (p && path.isAbsolute(p) ? p : undefined);

export type XdgUserDir = 'DOCUMENTS' | 'DESKTOP' | 'DOWNLOAD';

/**
 * Linux user folder (xdg-user-dirs), e.g. `XDG_DOCUMENTS_DIR="$HOME/Έγγραφα"` on a Greek install, read from
 * `$XDG_CONFIG_HOME/user-dirs.dirs` (or `~/.config/user-dirs.dirs`). Reads the file synchronously without invoking
 * `xdg-user-dir` because documentsDir() is called during paths.ts load. Returns undefined if unset,
 * disabled (`"$HOME/"`), or not an absolute path. Does not check whether it exists on disk.
 */
export function xdgUserDir(name: XdgUserDir, env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string | undefined {
  let text: string;
  try {
    text = fs.readFileSync(path.join(absolute(env.XDG_CONFIG_HOME) ?? path.join(home, '.config'), 'user-dirs.dirs'), 'utf8');
  } catch {
    return undefined;
  }
  let found: string | undefined;
  // lines of the form XDG_xxx_DIR="$HOME/yyy" or XDG_xxx_DIR="/yyy" (with \" and \\ inside); comments (#) do not match
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*XDG_([A-Z]+)_DIR\s*=\s*"((?:[^"\\]|\\.)*)"\s*$/.exec(line);
    if (m?.[1] === name) found = m[2].replace(/\\(.)/g, '$1'); // the last line wins, as in the shell
  }
  if (found === undefined) return undefined;
  const dir = found === '$HOME' || found.startsWith('$HOME/') ? path.join(home, found.slice('$HOME'.length)) : absolute(found);
  if (!dir || path.resolve(dir) === path.resolve(home)) return undefined;
  return dir;
}

/**
 * Documents folder (or home folder if missing). Windows: includes OneDrive (also with localized Greek name);
 * Linux: xdg-user-dirs folder (e.g. `~/Έγγραφα`); macOS: `~/Documents`.
 */
export function documentsDir(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  const candidates =
    platform === 'win32'
      ? [path.join(home, 'Documents'), path.join(home, 'OneDrive', 'Documents'), path.join(home, 'OneDrive', 'Έγγραφα')]
      : [platform === 'darwin' ? undefined : xdgUserDir('DOCUMENTS', env, home), path.join(home, 'Documents')];
  return candidates.find((c): c is string => c !== undefined && fs.existsSync(c)) ?? home;
}

/**
 * Local app data directory (window profiles, cache, book reading packs), strictly per OS:
 * Windows `%LOCALAPPDATA%` (fallback `~/AppData/Local`); macOS `~/Library/Application Support`; Linux `$XDG_DATA_HOME` (absolute
 * only) fallback `~/.local/share`. Outside Windows, `LOCALAPPDATA` is ignored (e.g. when inherited from Windows via WSLENV).
 */
export function localAppDataDir(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  if (platform === 'win32') return env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support');
  return absolute(env.XDG_DATA_HOME) ?? path.join(home, '.local', 'share');
}

/** The app folder inside `parent`: KnightBase if it exists, otherwise Ruru. */
export function appFolder(parent: string): string {
  const prev = path.join(parent, PREV_NAME);
  return fs.existsSync(prev) ? prev : path.join(parent, APP_NAME);
}

/** Inside the local app data directory (localAppDataDir): window profiles and optional book reading packs. */
export const appLocalDir = (): string => appFolder(localAppDataDir());

/** Is a server (old or new version) already running on the port? Synchronous via a small node process, since this runs before anything is loaded. */
function serverRunning(port: number): boolean {
  const code = `fetch('http://127.0.0.1:${port}/api/version',{signal:AbortSignal.timeout(1500)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))`;
  return spawnSync(process.execPath, ['-e', code], { timeout: 5000, windowsHide: true }).status === 0;
}

function tryRename(from: string, to: string): void {
  try {
    fs.renameSync(from, to);
    console.log(`Μετονομασία: ${from} → ${to}`);
  } catch (e) {
    console.error(`Η μετονομασία ${from} → ${to} δεν έγινε (θα ξαναδοκιμαστεί): ${(e as Error).message}`);
  }
}

/** Migrate SkakiBase folders to KnightBase folders (once; afterwards nothing to do). */
export function migrateFromSkakiBase(port: number): void {
  const docs = documentsDir();
  const local = localAppDataDir();
  const data = path.join(docs, PREV_NAME);
  // in order: the settings folder is renamed after the databases folder has become Documents\KnightBase
  const pairs = () => [
    [path.join(docs, OLD_NAME), data],
    [path.join(local, OLD_NAME), path.join(local, PREV_NAME)],
    [path.join(data, OLD_APP_SUBDIR), path.join(data, APP_SUBDIR)],
  ];
  const todo = ([from, to]: string[]) => fs.existsSync(from) && !fs.existsSync(to);
  if (!pairs().some(todo)) return;
  // old version is still running: skip for now (it would lose its folders while running)
  if (serverRunning(port)) return;
  for (let k = 0; k < 3; k++) {
    const pair = pairs()[k];
    if (todo(pair)) tryRename(pair[0], pair[1]);
  }
}
