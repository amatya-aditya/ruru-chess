/**
 * Native OS OCR and PDF page rendering, with no downloads:
 * - Windows 10/11 (`ocr.ps1`): PowerShell (Windows.Media.Ocr + Windows.Data.Pdf) via -EncodedCommand.
 * - macOS (`macos-ocr`, from `macos-ocr.swift`, contributed by R. L.): Apple Vision + PDFKit, no PowerShell.
 * - Linux: no native OCR (only the scanned-page reader `ppocr.ts`).
 *
 * The worker stays open and processes commands sequentially one by one, with timeouts and automatic restart
 * if it hangs or exits, enabling per-page progress and clean cancellation.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { psQuote } from '../psQuote.ts';

export interface OcrWord {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
}

export interface OcrPage {
  page: number;
  /** image dimensions in pixels */
  w: number;
  h: number;
  /** text lines, each with its words (empty without OCR) */
  lines: OcrWord[][];
  error?: string;
}

/** Windows OCR (and its page rendering) is available only on Windows. */
export const winOcrAvailable = (platform: NodeJS.Platform = process.platform): boolean => platform === 'win32';

/** Native OS OCR is available on Windows and macOS. */
export const systemOcrAvailable = (platform: NodeJS.Platform = process.platform): boolean => platform === 'win32' || platform === 'darwin';

/** Path to the compiled `macos-ocr` helper (bundled or in `.tools/`), or `null` if missing. */
export function macosOcrPath(arch: string = process.arch): string | null {
  const override = process.env.RURU_MACOS_OCR?.trim();
  if (override && fs.existsSync(override)) return override;
  const packaged = fileURLToPath(new URL('./macos-ocr', import.meta.url));
  if (fs.existsSync(packaged)) return packaged;
  const built = fileURLToPath(new URL(`../../../.tools/macos-ocr-${arch}`, import.meta.url));
  return fs.existsSync(built) ? built : null;
}

/** Whether native OCR is ready to run (always on Windows; on macOS when `macos-ocr` is present). */
export const ocrRuntimeAvailable = (platform: NodeJS.Platform = process.platform, arch: string = process.arch): boolean =>
  platform === 'win32' || (platform === 'darwin' && macosOcrPath(arch) !== null);

type Raw = { page?: number; w?: number; h?: number; lines?: Array<Array<[number, number, number, number, string]>>; error?: string; pages?: number; lang?: string };

export interface OcrOptions {
  timeoutMs?: number;
  startupTimeoutMs?: number;
}

export class SystemOcr {
  private p!: ChildProcessWithoutNullStreams;
  private buf = '';
  private waiting: Array<{ resolve: (r: Raw) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }> = [];
  private dead: Error | null = null;
  private stopped = false;
  private startup: Promise<{ pages: number; lang: string }>;
  private queue: Promise<unknown> = Promise.resolve();
  private pdf: string | null;
  private lang: string;
  private options: OcrOptions;
  /** PDF page count and OCR language once started */
  readonly ready: Promise<{ pages: number; lang: string }>;

  constructor(pdf: string | null, lang = 'en-US', options: OcrOptions = {}) {
    if (!systemOcrAvailable()) throw new Error('Το εγγενές OCR υπάρχει μόνο σε Windows και macOS');
    this.pdf = pdf;
    this.lang = lang;
    this.options = options;
    this.ready = this.startup = this.start();
    // (callers can invoke render/ocr directly without separately awaiting ready)
    void this.ready.catch(() => {});
  }

  private fail(p: ChildProcessWithoutNullStreams, error: Error): void {
    if (p !== this.p) return;
    this.dead ??= error;
    for (const w of this.waiting.splice(0)) {
      clearTimeout(w.timer);
      w.reject(this.dead);
    }
    this.buf = '';
    // a timed-out process must never respond to a subsequent FIFO request
    if (p.exitCode === null) p.kill('SIGKILL');
  }

  private start(): Promise<{ pages: number; lang: string }> {
    this.dead = null;
    this.buf = '';
    const { pdf, lang } = this;
    if (process.platform === 'darwin') {
      const bin = macosOcrPath() ?? fileURLToPath(new URL('./macos-ocr', import.meta.url));
      this.p = spawn(bin, [pdf ?? '', lang], { cwd: os.tmpdir() });
    } else {
      const script = fs.readFileSync(fileURLToPath(new URL('./ocr.ps1', import.meta.url)), 'utf8').replace(/^\uFEFF/, '');
      const command = `& {\n${script}\n} -Pdf ${psQuote(pdf ?? '')} -Lang ${psQuote(lang)}`;
      // (in the temp directory: PowerShell sometimes writes cache files to the working directory)
      this.p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], { windowsHide: true, cwd: os.tmpdir() });
    }
    const p = this.p;
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d: string) => {
      if (p !== this.p || this.dead) return;
      this.buf += d;
      for (let i = this.buf.indexOf('\n'); i >= 0; i = this.buf.indexOf('\n')) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (!line.startsWith('{')) continue;
        let r: Raw;
        try {
          r = JSON.parse(line) as Raw;
        } catch {
          continue;
        }
        const w = this.waiting.shift();
        if (w) {
          clearTimeout(w.timer);
          w.resolve(r);
        }
      }
    });
    p.stderr.resume();
    const label = process.platform === 'win32' ? 'των Windows' : 'του macOS';
    p.on('error', (e) => this.fail(p, new Error(`Το OCR ${label} δεν ξεκίνησε: ${e.message}`)));
    p.on('exit', () => this.fail(p, new Error(`Το OCR ${label} σταμάτησε`)));
    p.stdin.on('error', (e) => this.fail(p, e));
    return this.next(this.options.startupTimeoutMs ?? 30_000, 'OCR startup').then((r) => {
      if (r.error) {
        const error = new Error(r.error);
        this.fail(p, error);
        throw error;
      }
      return { pages: r.pages ?? 0, lang: r.lang ?? '' };
    });
  }

  private next(timeout: number, label: string): Promise<Raw> {
    if (this.dead) return Promise.reject(this.dead);
    const p = this.p;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(p, new Error(`${label} timed out after ${timeout} ms`)), timeout);
      this.waiting.push({ resolve, reject, timer });
    });
  }

  private send(cmd: string[]): Promise<OcrPage> {
    // serialize requests so responses stay unambiguous, even after a restart
    const request = this.queue.then(async () => {
      if (this.stopped) throw new Error('The system OCR was closed');
      if (this.dead) this.startup = this.start();
      await this.startup;
      if (this.stopped) throw new Error('The system OCR was closed');
      const p = this.p;
      const reply = this.next(this.options.timeoutMs ?? 180_000, `OCR page ${cmd[1]}`);
      p.stdin.write(`${cmd.join('\t')}\n`, (e) => {
        if (e) this.fail(p, e);
      });
      return reply;
    });
    this.queue = request.catch(() => {});
    return request.then(
      (x) => ({
        page: x.page ?? Number(cmd[1]),
        w: x.w ?? 0,
        h: x.h ?? 0,
        lines: (x.lines ?? []).map((l) => l.map(([x0, y0, w, h, text]) => ({ x: x0, y: y0, w, h, text }))),
        ...(x.error ? { error: x.error } : {}),
      }),
      (e: Error) => ({ page: Number(cmd[1]), w: 0, h: 0, lines: [], error: e.message }),
    );
  }

  /** Render a PDF page to an image of width `width` (to `bmp`, if given) and, with `ocr`, extract its words. */
  render(page: number, width: number, bmp: string | null, ocr: boolean): Promise<OcrPage> {
    return this.send(['render', String(page), String(Math.round(width)), bmp ?? '', ocr ? '1' : '0']);
  }

  /** Extract words from a BMP image. */
  ocr(page: number, bmp: string): Promise<OcrPage> {
    return this.send(['ocr', String(page), bmp]);
  }

  close(): void {
    this.kill();
  }

  kill(): void {
    this.stopped = true;
    this.fail(this.p, new Error('The system OCR was closed'));
  }
}

/** Compatibility alias for code/tests explicitly requesting Windows OCR. */
export class WinOcr extends SystemOcr {
  constructor(pdf: string | null, lang = 'en-US', options: OcrOptions = {}) {
    // (non-Windows: fail immediately without spawning a process; `pdf.ts` checks beforehand and never reaches this)
    if (!winOcrAvailable()) throw new Error('Το OCR των Windows υπάρχει μόνο στα Windows');
    super(pdf, lang, options);
  }
}
