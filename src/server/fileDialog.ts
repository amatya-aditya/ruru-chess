/**
 * File dialogs (open database, save, "Add engine", opening books), "Show in folder", and the
 * directory listing for the "Open" window.
 * - With Electron (standard install on any OS): Electron dialog via window.ts (askHost / showItem),
 *   attached to the app window.
 * - Without Electron: Windows PowerShell (Windows Forms), Linux zenity or kdialog, macOS osascript. Subprocesses
 *   always spawn with an argument array without a shell, and file/folder names are never interpolated into scripts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { findExecutable } from './desktop.ts';
import { HttpError } from './library.ts';
import { psQuote } from './psQuote.ts';
import { documentsDir } from './rename.ts';
import { askHost, type FileDialogRequest, type FileFilter } from './window.ts';

export type DialogKind = 'open' | 'save' | 'savebook' | 'savedb' | 'exe' | 'book' | 'text';

const isSave = (kind: DialogKind) => kind === 'save' || kind === 'savebook' || kind === 'savedb';

/** Filters in Windows dialog format ("Name|*.a;*.b|..."): single source of truth across all OSes. */
export function winFilter(kind: DialogKind): string {
  return kind === 'savedb'
    ? 'Βάση Ruru (*.kbdb)|*.kbdb'
    : kind === 'book' || kind === 'savebook'
    ? 'Βιβλία Polyglot (*.bin)|*.bin|Όλα τα αρχεία (*.*)|*.*'
    : kind === 'text'
    ? 'Κείμενο (*.txt)|*.txt|Όλα τα αρχεία (*.*)|*.*'
    : kind === 'exe'
    ? 'Μηχανές UCI (*.exe)|*.exe|Όλα τα αρχεία (*.*)|*.*'
    : kind === 'save'
      ? 'PGN (*.pgn)|*.pgn'
      : 'Βάσεις σκακιού (*.pgn;*.cbh;*.cbv;*.si4;*.si5;*.kbdb;*.7z;*.zip)|*.pgn;*.cbh;*.cbv;*.si4;*.si5;*.kbdb;*.skdb;*.7z;*.zip|PGN (*.pgn)|*.pgn|ChessBase (*.cbh;*.cbv)|*.cbh;*.cbv|Scid (*.si4;*.si5)|*.si4;*.si5|Αρχειοθήκες (*.7z;*.zip)|*.7z;*.zip|Όλα τα αρχεία (*.*)|*.*';
}

/** "Name|*.a;*.b|..." -> [{ name, extensions: ['a', 'b'] }]; `*.*` -> `*` (all files). */
export function parseWinFilter(filter: string): FileFilter[] {
  const parts = filter.split('|');
  const out: FileFilter[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const extensions = parts[i + 1]
      .split(';')
      .map((p) => p.trim())
      .map((p) => (p === '*.*' || p === '*' ? '*' : p.replace(/^\*\./, '')))
      .filter(Boolean);
    out.push({ name: parts[i], extensions: [...new Set(extensions)] });
  }
  return out;
}

/**
 * Per-OS filters: outside Windows, omit engine extension filters (no extension); on Linux, include uppercase
 * variants (`pgn`, `PGN`) because filters there are case-sensitive.
 */
export function dialogFilters(kind: DialogKind, platform: NodeJS.Platform = process.platform): FileFilter[] {
  if (kind === 'exe' && platform !== 'win32') return [];
  const filters = parseWinFilter(winFilter(kind));
  if (platform === 'win32' || platform === 'darwin') return filters;
  return filters.map((f) => ({ name: f.name, extensions: [...new Set(f.extensions.flatMap((e) => (e === '*' ? [e] : [e.toLowerCase(), e.toUpperCase()])))] }));
}

/** Request payload for Electron (without id): directory and filename are combined into one default path. */
export function hostDialogRequest(kind: DialogKind, initialDir: string, name: string, platform: NodeJS.Platform = process.platform): Omit<FileDialogRequest, 'id'> {
  return {
    type: 'file-dialog',
    mode: isSave(kind) ? 'save' : 'open',
    multi: kind === 'open',
    filters: dialogFilters(kind, platform),
    defaultPath: initialDir && name ? path.join(initialDir, name) : initialDir || name,
  };
}

const SAVE_EXT: Partial<Record<DialogKind, string>> = { save: '.pgn', savebook: '.bin', savedb: '.kbdb' };

/** Default save extension when missing (GTK, zenity, and osascript do not append it automatically like Windows). */
export function ensureExt(kind: DialogKind, file: string): string {
  const ext = SAVE_EXT[kind];
  return ext && !file.toLowerCase().endsWith(ext) ? file + ext : file;
}

// ---------------------------------------------------------------------------
// Windows: PowerShell (Windows Forms), kept verbatim from the legacy api.ts (golden test in fileDialog.test.ts)

/** PowerShell script for the Windows file dialog. */
export function powershellScript(kind: DialogKind, initialDir: string, name: string): string {
  const filter = winFilter(kind);
  const script = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Windows.Forms',
    '$owner = New-Object System.Windows.Forms.Form',
    '$owner.TopMost = $true',
    '$owner.ShowInTaskbar = $false',
    '$owner.StartPosition = "CenterScreen"',
    '$owner.Size = New-Object System.Drawing.Size(1,1)',
    '$owner.Show()',
    '$owner.Activate()',
    kind === 'save' || kind === 'savebook' || kind === 'savedb' ? '$d = New-Object System.Windows.Forms.SaveFileDialog' : '$d = New-Object System.Windows.Forms.OpenFileDialog',
    `$d.Filter = ${psQuote(filter)}`,
    kind === 'open' ? '$d.Multiselect = $true' : '',
    initialDir ? `$d.InitialDirectory = ${psQuote(initialDir)}` : '',
    name ? `$d.FileName = ${psQuote(name)}` : '',
    '$r = $d.ShowDialog($owner)',
    '$owner.Close()',
    'if ($r -eq [System.Windows.Forms.DialogResult]::OK) { if ($d.FileNames) { $d.FileNames -join "`n" } else { $d.FileName } }',
  ]
    .filter(Boolean)
    .join('\n');
  return script;
}

/** Windows file dialog (via PowerShell). */
function powershellDialog(kind: DialogKind, initialDir: string, name: string): Promise<string[]> {
  const encoded = Buffer.from(powershellScript(kind, initialDir, name), 'utf16le').toString('base64');
  return new Promise((resolve, reject) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-STA', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true });
    let out = '';
    p.stdout.on('data', (d: Buffer) => (out += d.toString('utf8')));
    p.on('error', reject);
    p.on('close', () => resolve(out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)));
  });
}

// ---------------------------------------------------------------------------
// Linux (zenity / kdialog) and macOS (osascript)

/** Initial dialog directory outside Windows: absolute `initialDir` if it exists, otherwise Documents. */
export function startDir(initialDir: string, fallback = documentsDir(), exists: (p: string) => boolean = fs.existsSync): string {
  return initialDir && path.posix.isAbsolute(initialDir) && exists(initialDir) ? initialDir : fallback;
}

/**
 * Initial path for zenity / kdialog: directory joined with filename (basename only), or directory with a trailing
 * "/" when no filename is given (otherwise zenity opens its parent). Always absolute, so never parsed as a flag (e.g. "-rf").
 */
export function startPath(dir: string, name: string): string {
  return name ? path.posix.join(dir, path.posix.basename(name)) : dir.replace(/\/*$/, '/');
}

const patterns = (f: FileFilter) => f.extensions.map((e) => (e === '*' ? '*' : `*.${e}`)).join(' ');

/** zenity arguments: initial path as a single `--filename=...` arg, multiple files separated by newlines (not "|"). */
export function zenityArgs(kind: DialogKind, start: string): string[] {
  const args = ['--file-selection', `--filename=${start}`];
  if (isSave(kind)) args.push('--save', '--confirm-overwrite');
  if (kind === 'open') args.push('--multiple', '--separator=\n');
  for (const f of dialogFilters(kind, 'linux')) args.push(`--file-filter=${f.name} | ${patterns(f)}`);
  return args;
}

/** kdialog arguments: initial path (absolute) and filters ("*.a *.b|Name", one per line), one file per line. */
export function kdialogArgs(kind: DialogKind, start: string): string[] {
  const filter = dialogFilters(kind, 'linux')
    .map((f) => `${patterns(f)}|${f.name}`)
    .join('\n');
  const args = [isSave(kind) ? '--getsavefilename' : '--getopenfilename', start];
  if (filter) args.push(filter);
  if (kind === 'open') args.push('--multiple', '--separate-output');
  return args;
}

/** zenity or kdialog (prefer kdialog on KDE); null if neither is installed. */
export function linuxDialogTool(env: NodeJS.ProcessEnv = process.env, has: (name: string) => boolean = (n) => findExecutable(n, env) !== null): 'zenity' | 'kdialog' | null {
  const order = /kde/i.test(env.XDG_CURRENT_DESKTOP ?? '') ? (['kdialog', 'zenity'] as const) : (['zenity', 'kdialog'] as const);
  return order.find((t) => has(t)) ?? null;
}

/**
 * macOS dialog AppleScript: static text with no user data interpolated. Values are passed via argv
 * after the fixed "ruru" marker (preventing osascript from parsing them as flags): mode, folder, name.
 */
export const OSASCRIPT = [
  'on run argv',
  'set mode to item 2 of argv',
  'set startDir to POSIX file (item 3 of argv)',
  'activate',
  'if mode is "save" then',
  'return POSIX path of (choose file name default name (item 4 of argv) default location startDir)',
  'else if mode is "multi" then',
  'set out to ""',
  'repeat with f in (choose file default location startDir with multiple selections allowed)',
  'set out to out & POSIX path of f & linefeed',
  'end repeat',
  'return out',
  'else',
  'return POSIX path of (choose file default location startDir)',
  'end if',
  'end run',
];

/** osascript arguments: the static script followed by "ruru", then mode, folder, and name verbatim. */
export function osascriptArgs(kind: DialogKind, dir: string, name: string): string[] {
  const mode = isSave(kind) ? 'save' : kind === 'open' ? 'multi' : 'one';
  return [...OSASCRIPT.flatMap((line) => ['-e', line]), 'ruru', mode, dir, path.posix.basename(name)];
}

/** Runs the dialog and reads one path per line; Cancel (exit 1, or osascript -128): []. */
function runDialog(cmd: string, args: string[]): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    const out: Buffer[] = [];
    p.stdout!.on('data', (d: Buffer) => out.push(d));
    p.on('error', reject);
    p.on('close', (code) =>
      resolve(
        code === 0
          ? Buffer.concat(out)
              .toString('utf8')
              .split('\n')
              .map((s) => s.replace(/\r$/, ''))
              .filter(Boolean)
          : [],
      ),
    );
  });
}

const withExt = (kind: DialogKind, paths: string[]) => (isSave(kind) ? paths.map((p) => ensureExt(kind, p)) : paths);

/** File dialog: uses Electron when available (on any OS), otherwise the native OS dialog. Cancel: []. */
export async function fileDialog(kind: DialogKind, initialDir: string, name: string): Promise<string[]> {
  const viaHost = askHost(hostDialogRequest(kind, initialDir, name));
  if (viaHost) return withExt(kind, await viaHost);
  if (process.platform === 'win32') return powershellDialog(kind, initialDir, name);
  const dir = startDir(initialDir);
  if (process.platform === 'darwin') return withExt(kind, await runDialog('osascript', osascriptArgs(kind, dir, name)));
  const tool = linuxDialogTool();
  if (!tool) throw new HttpError(501, 'Δεν βρέθηκε διάλογος αρχείων: εγκατέστησε το zenity (ή το kdialog). / No file dialog found: install zenity (or kdialog).');
  const start = startPath(dir, name);
  return withExt(kind, await runDialog(tool, tool === 'zenity' ? zenityArgs(kind, start) : kdialogArgs(kind, start)));
}

// ---------------------------------------------------------------------------
// "Show in folder" and the directory listing for "Open"

/**
 * Command to reveal a file or folder in the file manager without opening or executing it: Windows `explorer`
 * (folder, or `/select,` for a file); macOS `open` (folder) or `open -R` (file, and bundle folders with an extension
 * like `.app`, which plain `open` would launch); Linux `xdg-open` on folders only (for files, open their parent folder).
 */
export function revealCommand(p: string, isDir: boolean, platform: NodeJS.Platform = process.platform): { cmd: string; args: string[] } {
  if (platform === 'win32') return { cmd: 'explorer.exe', args: [isDir ? p : `/select,${p}`] };
  if (platform === 'darwin') return { cmd: 'open', args: isDir && !path.posix.extname(p.replace(/\/+$/, '')) ? [p] : ['-R', p] };
  return { cmd: 'xdg-open', args: [isDir ? p : path.posix.dirname(p)] };
}

/** Entry in the "Open" window (folders and chess databases only). */
export interface FsEntry {
  name: string;
  path: string;
  dir: boolean;
  size: number;
}

/**
 * Directory contents for the "Open" window. When omitted: drives on Windows, root `/` elsewhere. `parent`:
 * parent folder, '' for Windows drive root, null when "Up" is unavailable (drives, `/` root).
 */
export function listFolder(dir: string, platform: NodeJS.Platform = process.platform): { dir: string; parent: string | null; entries: FsEntry[] } {
  if (!dir && platform === 'win32') {
    // drives
    const drives = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((d) => `${d}:\\`).filter((d) => fs.existsSync(d));
    return { dir: '', parent: null, entries: drives.map((d) => ({ name: d, path: d, dir: true, size: 0 })) };
  }
  if (!dir) dir = '/';
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => !e.name.startsWith('$') && !e.name.startsWith('.'))
    .map((e) => {
      const p = path.join(dir, e.name);
      let size = 0;
      let isDir = e.isDirectory();
      try {
        const st = fs.statSync(p);
        size = st.size;
        isDir = st.isDirectory();
      } catch {
        // access denied
      }
      return { name: e.name, path: p, dir: isDir, size };
    })
    .filter((e) => e.dir || /\.(pgn|cbh|cbv|cbz|si4|si5|kbdb|skdb|7z|zip)$/i.test(e.name))
    .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, 'el') : a.dir ? -1 : 1));
  const parent = path.dirname(dir) === dir ? (platform === 'win32' ? '' : null) : path.dirname(dir);
  return { dir, parent, entries };
}
