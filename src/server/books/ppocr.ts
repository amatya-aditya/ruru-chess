/**
 * Read pages from images (scanned books, books with corrupted text) using PaddleOCR's PP-OCRv6
 * (Apache-2.0) on onnxruntime-node (MIT). Reads text much better than Windows OCR and provides per-character
 * position and confidence; piece symbols, which it does not recognize, are identified by shape (`figurines.ts`).
 *
 * Optional package: if absent, Windows OCR (`ocr.ts`) is used. The package is a folder containing
 * `ppocr.json` ({ runtime, det, rec, dict }, paths relative to the folder: onnxruntime-node, the two .onnx
 * models, and inference.yml with the dictionary): `%LOCALAPPDATA%\Ruru\ocr\ppocr`, or whatever is set in
 * `KNIGHTBASE_PPOCR_DIR` (tests). Optional `layout`: the page layout model (`layout.ts`); packs without it use the one
 * downloaded on its own (`layoutAddon`), if any.
 *
 * The model runs in its own worker process (`ppocr-worker.ts`), terminated via `kill`: with onnxruntime loaded,
 * normal process exit hung (10/11/2026), and this also frees its memory as soon as the book finishes.
 */
import { fork, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Cand, PLine } from './figurines.ts';
import type { Rect } from './layout.ts';
import type { Gray } from './vision.ts';
import { appLocalDir } from '../rename.ts';

export interface PpPack {
  dir: string;
  runtime: string;
  det: string;
  rec: string;
  dict: string;
  /** optional local ONNX model for piece symbol classification (N/B/R/Q/K/OTHER) */
  fig?: string;
  /** optional page layout model (PP-DocLayout-S, `layout.ts`) */
  layout?: string;
}

/** Where the page layout model goes when downloaded on its own, for packs without one (`scanpack.ts`). */
export const layoutAddon = (): string => path.join(appLocalDir(), 'ocr', 'layout', 'pp_doclayout_s.onnx');

/**
 * The page layout model: env KNIGHTBASE_LAYOUT_MODEL (a file, or `off`) -> ppocr.json `layout` -> the add-on.
 */
export function resolveLayoutModel(dir?: string, fromManifest?: string, addon: string = layoutAddon()): string | undefined {
  const env = process.env.KNIGHTBASE_LAYOUT_MODEL?.trim();
  if (env) {
    if (env === 'off' || env === '0') return undefined;
    const p = path.resolve(env);
    return fs.existsSync(p) ? p : undefined;
  }
  const mf = fromManifest?.trim();
  if (mf && dir) {
    const p = path.resolve(dir, mf);
    if (fs.existsSync(p)) return p;
  }
  return fs.existsSync(addon) ? addon : undefined;
}

/** Locate the local figurines.onnx model: env KNIGHTBASE_FIG_MODEL -> ppocr.json.fig -> default figurines.onnx. */
export function resolveFigModel(dir?: string, fromManifest?: string): string | undefined {
  const env = process.env.KNIGHTBASE_FIG_MODEL?.trim();
  if (env) {
    if (env === 'off' || env === '0') return undefined;
    const p = path.resolve(env);
    return fs.existsSync(p) ? p : undefined;
  }
  const mf = fromManifest?.trim();
  if (mf) {
    if (mf === 'off' || mf === '0') return undefined;
    const p = dir ? path.resolve(dir, mf) : path.resolve(mf);
    if (fs.existsSync(p)) return p;
  }
  const bundled = fileURLToPath(new URL('./figurines.onnx', import.meta.url));
  return fs.existsSync(bundled) ? bundled : undefined;
}

/** The package, if installed (all its files exist). */
export function findPpocr(): PpPack | null {
  const dir = process.env.KNIGHTBASE_PPOCR_DIR || path.join(appLocalDir(), 'ocr', 'ppocr');
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'ppocr.json'), 'utf8')) as Partial<PpPack>;
    if (!m.runtime || !m.det || !m.rec || !m.dict) return null;
    const fig = resolveFigModel(dir, m.fig);
    const layout = resolveLayoutModel(dir, m.layout);
    const pack: PpPack = { dir, runtime: path.resolve(dir, m.runtime), det: path.resolve(dir, m.det), rec: path.resolve(dir, m.rec), dict: path.resolve(dir, m.dict), ...(fig ? { fig } : {}), ...(layout ? { layout } : {}) };
    return [pack.runtime, pack.det, pack.rec, pack.dict].every((f) => fs.existsSync(f)) ? pack : null;
  } catch {
    return null;
  }
}

export interface PpPage {
  lines: PLine[];
  /** candidate piece symbols on the page (`line`: index into `lines`) */
  cands: Cand[];
  /** column cells in reading order (image pixels), with a page layout model (`layout.ts`) */
  cells?: Rect[];
  ms: number;
}

type Reply = { id: number; error?: string } & Partial<PpPage>;

export class PpOcr {
  private p: ChildProcess;
  private next = 1;
  private waiting = new Map<number, { resolve: (r: Reply) => void; reject: (e: Error) => void }>();
  private dead: Error | null = null;
  /** resolves once models are loaded (otherwise rejects with error) */
  readonly ready: Promise<void>;

  /** `detSide`: longest image side during line detection (larger = slower, more memory) */
  constructor(pack: PpPack, threads = Number(process.env.KNIGHTBASE_PPOCR_THREADS) || Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2))), detSide = Number(process.env.KNIGHTBASE_PPOCR_DET) || 1600) {
    // (empty execArgv: avoid server's --watch/--inspect; Node ≥ 24 runs .ts natively)
    // (KNIGHTBASE_PPOCR_STDERR: show worker stderr for debugging; otherwise a worker crash just means
    // "worker stopped" and pages silently fall back to Windows OCR)
    this.p = fork(fileURLToPath(new URL('./ppocr-worker.ts', import.meta.url)), [], { serialization: 'advanced', execArgv: [], stdio: ['ignore', 'ignore', process.env.KNIGHTBASE_PPOCR_STDERR ? 'inherit' : 'ignore', 'ipc'], windowsHide: true });
    const fail = (e: Error) => {
      this.dead ??= e;
      for (const w of this.waiting.values()) w.reject(this.dead);
      this.waiting.clear();
    };
    this.p.on('message', (r: Reply) => {
      const w = this.waiting.get(r.id);
      this.waiting.delete(r.id);
      w?.resolve(r);
    });
    this.p.on('error', (e) => fail(new Error(`Ο αναγνώστης δεν ξεκίνησε: ${e.message}`)));
    this.p.on('exit', () => fail(new Error('Ο αναγνώστης σταμάτησε')));
    this.ready = this.send({ init: { runtime: pack.runtime, det: pack.det, rec: pack.rec, dict: pack.dict, ...(pack.fig ? { fig: pack.fig } : {}), ...(pack.layout ? { layout: pack.layout } : {}), threads, detSide } }).then((r) => {
      if (r.error) throw new Error(`Ο αναγνώστης δεν φόρτωσε τα μοντέλα: ${r.error}`);
    });
    // (without this, an unexpected load error at this point would crash the server)
    this.ready.catch(() => {});
  }

  private send(msg: object): Promise<Reply> {
    if (this.dead) return Promise.reject(this.dead);
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.p.send({ id, ...msg }, (e) => {
        if (!e) return;
        this.waiting.delete(id);
        reject(e);
      });
    });
  }

  /** The lines of a grayscale page image, with glyphs and candidate piece symbols. */
  async read(page: number, img: Gray): Promise<PpPage> {
    await this.ready;
    const r = await this.send({ page, w: img.w, h: img.h, px: img.px });
    if (r.error) throw new Error(r.error);
    return { lines: r.lines ?? [], cands: r.cands ?? [], ...(r.cells ? { cells: r.cells } : {}), ms: r.ms ?? 0 };
  }

  /** Terminate (always via kill: see the file header). */
  close(): void {
    this.dead ??= new Error('Ο αναγνώστης έκλεισε');
    if (this.p.exitCode === null) this.p.kill();
  }
}
