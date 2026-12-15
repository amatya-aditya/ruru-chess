/**
 * OS integration when running without Electron (dev / portable): detects an available Chromium-based browser
 * (for `--app` windows and EPUB-to-PDF printing), resolves the command to open a link in the user's browser,
 * and spawns background processes without crashing the server if the executable is missing.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';

/** Chromium-based executables on Linux, in preference order (matching Windows: Edge first, then Chrome). */
const LINUX_NAMES = ['microsoft-edge', 'microsoft-edge-stable', 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
/** macOS app bundles: .app directory and the executable inside Contents/MacOS. */
const MAC_APPS = ['Microsoft Edge', 'Google Chrome', 'Chromium'];

/**
 * Candidate Chromium-based browsers in preference order (whether installed or not). Windows: Edge (x86, x64),
 * Chrome (x64, x86, per-user); macOS: `/Applications` and `~/Applications`; Linux: LINUX_NAMES entries across
 * each absolute directory in PATH. Paths use the target OS format (including in tests).
 */
export function chromiumCandidates(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string[] {
  if (platform === 'win32') {
    const pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const pf = env.ProgramFiles || 'C:\\Program Files';
    const local = env.LOCALAPPDATA || '';
    return [
      path.win32.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.win32.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.win32.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.win32.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ...(local ? [path.win32.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
    ];
  }
  if (platform === 'darwin') {
    const roots = ['/Applications', path.posix.join(home, 'Applications')];
    return MAC_APPS.flatMap((app) => roots.map((root) => path.posix.join(root, `${app}.app`, 'Contents', 'MacOS', app)));
  }
  const dirs = pathDirs(env);
  const all = LINUX_NAMES.flatMap((name) => dirs.map((d) => path.posix.join(d, name)));
  // snap packages last: they cannot write to hidden home directories (profiles in ~/.local/share) or access the server's /tmp
  const snap = (p: string) => p.startsWith('/snap/');
  return [...all.filter((p) => !snap(p)), ...all.filter(snap)];
}

/** PATH directories on Linux / macOS: absolute paths only (a '.' would execute binaries from cwd), deduplicated. */
const pathDirs = (env: NodeJS.ProcessEnv) => [...new Set((env.PATH ?? '').split(':').filter((d) => path.posix.isAbsolute(d)))];

/** Executable in PATH on Linux / macOS (e.g. zenity): full path if it exists and is executable, otherwise null. */
export function findExecutable(name: string, env: NodeJS.ProcessEnv = process.env): string | null {
  return pathDirs(env).map((d) => path.posix.join(d, name)).find((p) => usableFile(p, 'linux')) ?? null;
}

/** Exists as a regular file; outside Windows, also requires execute permission (following symlinks). */
function usableFile(file: string, platform: NodeJS.Platform): boolean {
  if (platform === 'win32') return fs.existsSync(file);
  try {
    if (!fs.statSync(file).isFile()) return false;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export interface ChromiumOptions {
  env?: NodeJS.ProcessEnv;
  home?: string;
  /** exists and is executable? (for tests, without touching the real disk) */
  usable?: (file: string) => boolean;
}

/** First available Chromium-based browser (Edge / Chrome / Chromium), or null. */
export function findChromium(platform: NodeJS.Platform = process.platform, opts: ChromiumOptions = {}): string | null {
  const usable = opts.usable ?? ((f: string) => usableFile(f, platform));
  return chromiumCandidates(platform, opts.env ?? process.env, opts.home ?? os.homedir()).find(usable) ?? null;
}

/**
 * Command to open a URL in the default browser: Windows `rundll32 url.dll,FileProtocolHandler` (explorer.exe
 * silently truncates URLs with '&' or opens a folder), macOS `open`, Linux `xdg-open`. Allows `http:` / `https:` only:
 * on Linux `xdg-open` would also open (or execute) local files such as `file:` or `.desktop`. Returns null for anything
 * else, including strings starting with '-' or containing control characters (parsed as flags / stripped by URL parser).
 */
export function openUrlCommand(url: string, platform: NodeJS.Platform = process.platform): { cmd: string; args: string[] } | null {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || /[\x00-\x1f\x7f]/.test(url)) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  } catch {
    return null;
  }
  if (platform === 'win32') return { cmd: 'rundll32.exe', args: ['url.dll,FileProtocolHandler', url] };
  return { cmd: platform === 'darwin' ? 'open' : 'xdg-open', args: [url] };
}

/**
 * Spawns a detached background process independent of the server. If the executable is missing (e.g. `xdg-open` on
 * headless Linux), logs the error: without an 'error' listener, ENOENT would crash the server.
 */
export function spawnDetached(cmd: string, args: string[], opts: SpawnOptions = {}): ChildProcess | null {
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', ...opts });
    child.on('error', (e) => console.error(`Δεν ξεκίνησε το ${cmd}: ${e.message}`));
    child.unref();
    return child;
  } catch (e) {
    console.error(`Δεν ξεκίνησε το ${cmd}: ${(e as Error).message}`);
    return null;
  }
}
