/**
 * Scanned-books pack: optional download for "Book to Database", bundling the image reader (PP-OCRv6 +
 * onnxruntime, `ppocr.ts`) and the diagram detector (chess-diagram-net, `diagramnet.ts`). Without it, scanned pages
 * fall back to Windows OCR on Windows (much weaker) and are unsupported elsewhere. One archive per OS
 * (`SCAN_PACKS`), built with `scripts/make-scan-pack.mjs --target`: currently only Windows x64 is uploaded, under
 * release v3.2.0 on GitHub (subsequent releases fetch it from there). Verified here via SHA-256 and extracted with the
 * app's bundled 7-Zip to the locations checked by `findPpocr` / `findDiagramNet`. New archive = new SHA-256, so update
 * the URL here too.
 *
 * On Windows, onnxruntime.dll requires the Microsoft Visual C++ Redistributable: without it the download does not
 * start and the user is shown what is missing. On Linux / macOS there is no such requirement; native libraries
 * (.node, .so, .dylib) are marked executable (zip does not preserve permissions) and on macOS the "quarantine"
 * attribute is cleared (`prepareNative`). After installation the reader is started once as a smoke check; if it fails
 * to launch, the pack is removed. Any pre-existing pack (e.g. placed manually) is used on any OS, even when no
 * downloadable archive is configured.
 *
 * The page layout model (`layout.ts`) is also offered on its own (`LAYOUT_MODEL`, 4.9 MB) for packs installed
 * before it was part of the pack.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { Router } from '../http.ts';
import { HttpError } from '../library.ts';
import { download } from '../downloads.ts';
import { sevenZipPath } from '../db/importer.ts';
import { appLocalDir } from '../rename.ts';
import { findDiagramNet } from './diagramnet.ts';
import { findPpocr, layoutAddon, PpOcr } from './ppocr.ts';

export interface PackSource {
  url: string;
  bytes: number;
  sha256: string;
}

/** OS and architecture in Node naming (`win32-x64`): matches the layout used by onnxruntime-node in `bin/`. */
export type PackTarget = 'win32-x64' | 'linux-x64' | 'linux-arm64' | 'darwin-arm64' | 'darwin-x64';
export const packTarget = (platform: string = process.platform, arch: string = process.arch): string => `${platform}-${arch}`;

/**
 * Packages per platform. `linux-x64`, `linux-arm64`, `darwin-arm64` are built with `make-scan-pack.mjs --target`
 * and uploaded as assets on release v4.1.0 (Windows x64 stays on v3.2.0). `darwin-x64`: `null`
 * (onnxruntime-node 1.31.1 has no Intel Mac binary; native macOS Vision OCR is used there).
 */
export const SCAN_PACKS: Record<PackTarget, PackSource | null> = {
  'win32-x64': {
    url: 'https://github.com/RuruChess/ruru-chess/releases/download/v3.2.0/Ruru-Chess-Scan-Pack-win-x64.zip',
    bytes: 37_676_101,
    sha256: '6dff300d9eee20119b4e68b692c80a086d0f32b353d09e336a6b0a9e874e283d',
  },
  'linux-x64': {
    url: 'https://github.com/RuruChess/ruru-chess/releases/download/v4.1.0/Ruru-Chess-Scan-Pack-linux-x64.zip',
    bytes: 44_076_586,
    sha256: '445b0f71eada9b274e6e3a732c61fad3cd14aca67e098b3d5296069dc786de27',
  },
  'linux-arm64': {
    url: 'https://github.com/RuruChess/ruru-chess/releases/download/v4.1.0/Ruru-Chess-Scan-Pack-linux-arm64.zip',
    bytes: 36_221_259,
    sha256: 'fe2323821afd7c1854560f8fef7bf20553569f201b9077687c4980afd362845b',
  },
  'darwin-arm64': {
    url: 'https://github.com/RuruChess/ruru-chess/releases/download/v4.1.0/Ruru-Chess-Scan-Pack-darwin-arm64.zip',
    bytes: 38_670_347,
    sha256: '3a7c4fac39f786ddb8d57ba5cd554651e749611427ee0737c7c06018c4b95a85',
  },
  'darwin-x64': null,
};

/**
 * The page layout model on its own (PP-DocLayout-S, PaddlePaddle, Apache-2.0; ONNX converted from the official weights
 * with paddle2onnx 2.1.0, opset 17): the same file for every OS, saved where `findPpocr` looks for it when the pack
 * has none (`layoutAddon`).
 */
export const LAYOUT_MODEL: PackSource = {
  url: 'https://github.com/RuruChess/ruru-chess/releases/download/v4.2.0/pp_doclayout_s.onnx',
  bytes: 4_904_714,
  sha256: 'e3f62a17e6d5a3e8334e979001a69bdc3c79bc45a55c0d6a98f33e657903b327',
};

/** Download the page layout model (SHA-256 checked) and put it at `file`. */
export async function installLayoutModel(src: PackSource, dir: string, file: string, progress: (got: number, total: number) => void, signal: AbortSignal): Promise<void> {
  const got = await fetchScanPack(src, dir, progress, signal);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.rmSync(file, { force: true });
  fs.renameSync(got, file);
}

/** Scan pack for a platform, if available (`KNIGHTBASE_SCANPACK_URL`: override archive URL for testing). */
export function scanPackFor(target: string = packTarget(), envUrl = process.env.KNIGHTBASE_SCANPACK_URL): PackSource | null {
  const src = (SCAN_PACKS as Record<string, PackSource | null>)[target] ?? null;
  return src && envUrl ? { ...src, url: envUrl } : src;
}

/** The Windows x64 scan pack (same as before). */
export const SCAN_PACK: PackSource = scanPackFor('win32-x64')!;

/** The scan pack subdirectories inside the app data directory (`appLocalDir`). */
const PARTS = ['ocr/ppocr', 'diagram/cdn'];

/** Microsoft download page for the Visual C++ Redistributable. */
export const VC_REDIST_URL = 'https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist';
const VC_DLLS = ['msvcp140.dll', 'msvcp140_1.dll', 'msvcp140_atomic_wait.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'];

/** Missing Visual C++ Redistributable (x64) DLLs required by onnxruntime.dll (Windows only). */
export function vcRuntimeMissing(system32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32'), platform: NodeJS.Platform = process.platform): string[] {
  if (platform !== 'win32') return [];
  return VC_DLLS.filter((f) => !fs.existsSync(path.join(system32, f)));
}

/** Linux / macOS native libraries: `.node`, `.dylib`, `.so`, `.so.1`, `.so.1.31.1` */
const NATIVE_RE = /\.(?:node|dylib)$|\.so(?:\.\d+)*$/i;

/** Native libraries under `dir`, regular files only (skip symlinks and their targets). */
export function nativeFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && NATIVE_RE.test(e.name))
    .map((e) => path.join(e.parentPath, e.name))
    .sort();
}

/**
 * Linux / macOS: set execute permission on the pack's native libraries (7-Zip extracts them without it) and, on
 * macOS, strip the "quarantine" attribute once across the directory (best-effort). No-op on Windows.
 */
export function prepareNative(dir: string, platform: NodeJS.Platform = process.platform): void {
  if (platform === 'win32') return;
  for (const f of nativeFiles(dir)) fs.chmodSync(f, 0o755);
  if (platform === 'darwin') {
    try {
      execFileSync('xattr', ['-dr', 'com.apple.quarantine', dir], { stdio: 'ignore' });
    } catch {
      // no quarantine attribute or no xattr tool: nothing to do
    }
  }
}

export const scanPackInstalled = (): boolean => Boolean(findPpocr() && findDiagramNet());

function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('error', reject)
      .on('data', (c) => h.update(c))
      .on('end', () => resolve(h.digest('hex')));
  });
}

/** Download into `<dir>\_downloads` (resumable, like databases) and verify SHA-256. Returns the file path. */
export async function fetchScanPack(src: PackSource, dir: string, progress: (got: number, total: number) => void, signal: AbortSignal): Promise<string> {
  const zip = path.join(dir, '_downloads', path.basename(new URL(src.url).pathname));
  fs.mkdirSync(path.dirname(zip), { recursive: true });
  await download(src.url, zip, signal, progress);
  if ((await sha256(zip)) !== src.sha256) {
    fs.rmSync(zip, { force: true });
    throw new Error('Το αρχείο που κατέβηκε δεν είναι το σωστό (έλεγχος SHA-256) — δοκίμασε ξανά');
  }
  return zip;
}

/**
 * Extract into `dir`: pack folders replace any existing ones (and on Linux / macOS the reader libraries are prepared
 * via `prepareNative`). The archive is always deleted afterward.
 */
export function unpackScanPack(zip: string, dir: string, platform: NodeJS.Platform = process.platform): void {
  const tmp = path.join(dir, '_scanpack');
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
    execFileSync(sevenZipPath(), ['x', '-y', `-o${tmp}`, zip], { stdio: 'ignore', windowsHide: true });
    for (const p of PARTS) if (!fs.existsSync(path.join(tmp, p))) throw new Error(`Το πακέτο δεν έχει τον φάκελο ${p}`);
    for (const p of PARTS) {
      const dest = path.join(dir, p);
      fs.rmSync(dest, { recursive: true, force: true });
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.renameSync(path.join(tmp, p), dest);
    }
    prepareNative(path.join(dir, 'ocr', 'ppocr'), platform);
  } finally {
    fs.rmSync(zip, { force: true });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Can the reader start on this machine? (loads the models and exits; `null` = yes, otherwise the error) */
async function readerError(): Promise<string | null> {
  const pack = findPpocr();
  if (!pack) return 'δεν βρέθηκε μετά την εγκατάσταση';
  const pp = new PpOcr(pack, 1);
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('δεν απάντησε σε 2 λεπτά')), 120_000);
  });
  try {
    await Promise.race([pp.ready, late]);
    return null;
  } catch (e) {
    return (e as Error).message;
  } finally {
    clearTimeout(timer);
    pp.close();
  }
}

interface PackState {
  status: 'downloading' | 'installing' | 'done' | 'error';
  got: number;
  total: number;
  error?: string;
  /** Visual C++ Redistributable missing: show the Microsoft download link to the user */
  vcRedist?: boolean;
}

/** `platform` / `arch`: host machine values (overridden only in tests) */
export function registerScanPack(r: Router, platform: NodeJS.Platform = process.platform, arch: string = process.arch): void {
  let state: PackState | null = null;
  const emit = () => r.broadcast('scanPack', state);
  let layoutState: PackState | null = null;
  const emitLayout = () => r.broadcast('scanPackLayout', layoutState);
  const win = platform === 'win32';
  const target = packTarget(platform, arch);
  // (no archive for this platform: skip download; an already-installed pack is still used normally)
  const pack = scanPackFor(target);
  const supported = pack !== null;

  // (ramGB: host RAM for the button warning; the reader needs ~1 GB)
  r.get('/api/book/scanpack', () => ({
    supported,
    installed: scanPackInstalled(),
    target,
    bytes: pack?.bytes ?? 0,
    vcRedistUrl: win ? VC_REDIST_URL : null,
    ramGB: Math.round(os.totalmem() / 2 ** 30),
    state,
    layout: { installed: Boolean(findPpocr()?.layout), bytes: LAYOUT_MODEL.bytes, state: layoutState },
  }));

  // the page layout model alone, for a pack installed without it
  r.post('/api/book/scanpack/layout', () => {
    if (!findPpocr()) throw new HttpError(409, 'Εγκατάστησε πρώτα τον αναγνώστη σκαναρισμένων');
    if (layoutState?.status === 'downloading') throw new HttpError(409, 'Γίνεται ήδη η λήψη');
    const st: PackState = { status: 'downloading', got: 0, total: LAYOUT_MODEL.bytes };
    layoutState = st;
    void (async () => {
      try {
        await installLayoutModel(LAYOUT_MODEL, appLocalDir(), layoutAddon(), (got, total) => {
          st.got = got;
          st.total = total || LAYOUT_MODEL.bytes;
        }, new AbortController().signal);
        st.status = 'done';
      } catch (e) {
        st.status = 'error';
        st.error = (e as Error).message;
      }
      emitLayout();
    })();
    emitLayout();
    return st;
  });

  r.post('/api/book/scanpack/install', () => {
    if (!pack) throw new HttpError(409, `Ο αναγνώστης σκαναρισμένων δεν διατίθεται για αυτό το λειτουργικό (${target})`);
    if (state?.status === 'downloading' || state?.status === 'installing') throw new HttpError(409, 'Γίνεται ήδη η λήψη');
    const missing = vcRuntimeMissing(undefined, platform);
    if (missing.length) {
      state = {
        status: 'error',
        got: 0,
        total: 0,
        vcRedist: true,
        error: `Ο αναγνώστης χρειάζεται το δωρεάν «Microsoft Visual C++ Redistributable» (x64), που λείπει (${missing.join(', ')}). Εγκατέστησέ το από τη Microsoft και πάτα ξανά τη λήψη.`,
      };
      emit();
      return state;
    }
    const st: PackState = { status: 'downloading', got: 0, total: pack.bytes };
    state = st;
    let last = 0;
    void (async () => {
      const dir = appLocalDir();
      try {
        const zip = await fetchScanPack(pack, dir, (got, total) => {
          st.got = got;
          st.total = total || pack.bytes;
          if (Date.now() - last > 400) {
            last = Date.now();
            emit();
          }
        }, new AbortController().signal);
        st.status = 'installing';
        emit();
        unpackScanPack(zip, dir, platform);
        const err = await readerError();
        if (err) {
          for (const p of PARTS) fs.rmSync(path.join(dir, p), { recursive: true, force: true });
          throw new Error(`Ο αναγνώστης δεν ξεκινά σε αυτόν τον υπολογιστή (${err}).${win ? ' Τα σκαναρισμένα συνεχίζουν με το OCR των Windows.' : ''}`);
        }
        st.status = 'done';
      } catch (e) {
        st.status = 'error';
        st.error = (e as Error).message;
      }
      emit();
    })();
    emit();
    return st;
  });
}
