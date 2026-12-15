/**
 * The PDF view's "Header" on a scanned page (POST /api/book/header-ocr): the snip (an image) is read with
 * the scanned-page reader (PP-OCR, when installed) or with the operating system's native OCR, and its words
 * become lines of text (headerSnip.ts: `textLines`), top to bottom. The reader stays open for a while
 * after reading (the next header usually comes within a few seconds) and closes by itself.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { textLines, type TextPiece } from '../../core/headerSnip.ts';
import { lineText, type PLine } from './figurines.ts';
import { SystemOcr, ocrRuntimeAvailable, type OcrPage } from './ocr.ts';
import { PpOcr, findPpocr } from './ppocr.ts';
import { writeBmp, type Gray } from './vision.ts';

/** how long the reader stays open without a new header */
const IDLE_MS = 90_000;

/**
 * A white margin around the snip: text touching the edge of the image (the rectangle is usually drawn
 * tightly around the names) is read worse by both readers (e.g. the dash between the players is lost).
 */
export function padWhite(img: Gray, pad = Math.max(16, Math.round(Math.min(img.h, 400) * 0.25))): Gray {
  const w = img.w + 2 * pad;
  const h = img.h + 2 * pad;
  const px = new Uint8Array(w * h).fill(255);
  for (let y = 0; y < img.h; y++) px.set(img.px.subarray(y * img.w, (y + 1) * img.w), (y + pad) * w + pad);
  return { w, h, px };
}

/** The words of the operating system's OCR as pieces of text (baseline: the bottom of the word). */
export function systemPieces(page: Pick<OcrPage, 'lines'>): TextPiece[] {
  return page.lines.flat().map((w) => ({ str: w.text, x: w.x, y: w.y + w.h, w: w.w, h: w.h }));
}

/** The lines of the scanned-page reader as pieces of text (one per line box). */
export function ppPieces(lines: readonly PLine[]): TextPiece[] {
  return lines.map((l) => ({ str: lineText(l), x: l.box.x0, y: l.box.y1, w: l.box.x1 - l.box.x0, h: l.box.y1 - l.box.y0 }));
}

type Engine = { kind: 'ppocr'; ocr: PpOcr } | { kind: 'system'; ocr: SystemOcr };
let engine: Engine | null = null;
let idle: ReturnType<typeof setTimeout> | null = null;
/** one reading at a time (the reader takes commands serially) */
let queue: Promise<unknown> = Promise.resolve();

function closeEngine(): void {
  if (idle) clearTimeout(idle);
  idle = null;
  const e = engine;
  engine = null;
  if (e?.kind === 'ppocr') e.ocr.close();
  else e?.ocr.kill();
}

function getEngine(): Engine {
  if (engine) return engine;
  const pack = findPpocr();
  // (no page layout model: a header snip is one block)
  if (pack) engine = { kind: 'ppocr', ocr: new PpOcr({ ...pack, layout: undefined }) };
  else if (ocrRuntimeAvailable()) engine = { kind: 'system', ocr: new SystemOcr(null) };
  else throw new Error('Δεν υπάρχει OCR σε αυτόν τον υπολογιστή (ούτε ο αναγνώστης σκαναρισμένων)');
  return engine;
}

/** The text lines of a header image, and which reader read it. */
export function headerOcr(crop: Gray): Promise<{ lines: string[]; engine: 'ppocr' | 'system' }> {
  const run = queue.then(async () => {
    if (idle) clearTimeout(idle);
    const e = getEngine();
    const img = padWhite(crop);
    try {
      if (e.kind === 'ppocr') {
        const r = await e.ocr.read(1, img);
        return { lines: textLines(ppPieces(r.lines)), engine: e.kind };
      }
      const bmp = path.join(os.tmpdir(), `ruru-header-${process.pid}-${Date.now()}.bmp`);
      fs.writeFileSync(bmp, writeBmp(img));
      try {
        const r = await e.ocr.ocr(1, bmp);
        if (r.error) throw new Error(r.error);
        return { lines: textLines(systemPieces(r)), engine: e.kind };
      } finally {
        fs.rmSync(bmp, { force: true });
      }
    } catch (err) {
      // (the reader may have stopped: it starts over next time)
      closeEngine();
      throw err;
    } finally {
      if (engine) {
        idle = setTimeout(closeEngine, IDLE_MS);
        idle.unref?.();
      }
    }
  });
  queue = run.catch(() => {});
  return run;
}
