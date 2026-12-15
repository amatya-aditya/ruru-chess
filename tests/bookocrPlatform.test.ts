/**
 * Test: scanned PDFs on non-Windows platforms (PLATFORMS.md §4). Windows OCR (`ocr.ts`) never spawns PowerShell on
 * Linux / macOS; parsing proceeds without it and the import error explains what is missing. The OS is spoofed
 * only inside the test (`process.platform`); `spawn` is spied on, with no downloads.
 */
import { afterAll, describe, expect, it, vi } from 'vitest';
import * as cp from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

vi.mock('node:child_process', async (orig) => {
  const m = await orig<typeof import('node:child_process')>();
  return { ...m, spawn: vi.fn(m.spawn) };
});

import { SystemOcr, WinOcr, ocrRuntimeAvailable, systemOcrAvailable, winOcrAvailable } from '../src/server/books/ocr.ts';
import { readPdfBook } from '../src/server/books/pdf.ts';
import { scannedNoTextError } from '../src/server/books/import.ts';
import { snipPdf } from '../src/server/books/snip.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-ocr-platform-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** Run `fn` with a different `process.platform` (and restore it afterward). */
async function asPlatform<T>(platform: NodeJS.Platform, fn: () => T | Promise<T>): Promise<T> {
  const desc = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { ...desc, value: platform });
  try {
    return await fn();
  } finally {
    Object.defineProperty(process, 'platform', desc);
  }
}

/** number of times PowerShell was spawned since the start of the test */
const powershell = () => vi.mocked(cp.spawn).mock.calls.filter(([cmd]) => /powershell/i.test(String(cmd))).length;

describe('OCR των Windows εκτός Windows', () => {
  it('υπάρχει μόνο στα Windows', () => {
    expect(winOcrAvailable('win32')).toBe(true);
    expect(winOcrAvailable('linux')).toBe(false);
    expect(winOcrAvailable('darwin')).toBe(false);
    expect(systemOcrAvailable('win32')).toBe(true);
    expect(systemOcrAvailable('darwin')).toBe(true);
    expect(systemOcrAvailable('linux')).toBe(false);
    expect(ocrRuntimeAvailable('win32')).toBe(true);
    expect(ocrRuntimeAvailable('linux')).toBe(false);
    const fakeMacHelper = path.join(root, 'fake-macos-ocr');
    fs.writeFileSync(fakeMacHelper, '');
    const prevEnv = process.env.RURU_MACOS_OCR;
    try {
      delete process.env.RURU_MACOS_OCR;
      expect(ocrRuntimeAvailable('darwin', 'arm64')).toBe(false);
      process.env.RURU_MACOS_OCR = fakeMacHelper;
      expect(ocrRuntimeAvailable('darwin', 'arm64')).toBe(true);
    } finally {
      if (prevEnv === undefined) delete process.env.RURU_MACOS_OCR;
      else process.env.RURU_MACOS_OCR = prevEnv;
    }
  });

  it('ο constructor αποτυγχάνει αμέσως, χωρίς PowerShell', async () => {
    vi.mocked(cp.spawn).mockClear();
    for (const p of ['linux', 'darwin'] as const) {
      await asPlatform(p, () => expect(() => new WinOcr(null)).toThrow(/μόνο στα Windows/));
    }
    await asPlatform('linux', () => expect(() => new SystemOcr(null)).toThrow(/Windows και macOS/));
    expect(powershell()).toBe(0);
  });

  it('σκαναρισμένη σελίδα χωρίς αναγνώστη: καμία διεργασία, κανένα σφάλμα, κανένα κείμενο', async () => {
    // a full-image page (like a scanned book), with a small amount of "ink"
    const img = { w: 300, h: 420, px: new Uint8Array(300 * 420).fill(255) };
    for (let y = 60; y < 80; y++) img.px.fill(0, y * 300 + 40, y * 300 + 260);
    const file = path.join(root, 'scan.pdf');
    fs.writeFileSync(file, snipPdf([{ img, dpi: 100 }]));
    vi.mocked(cp.spawn).mockClear();
    let ocr = 0;
    const book = await asPlatform('linux', () => readPdfBook(file, { ppocr: null, diagramNet: null, vlm: null, onText: (s) => (ocr = s.ocr) }));
    // (the page needed OCR, which is unavailable outside Windows without the reader)
    expect(ocr).toBe(1);
    expect(book.pages).toBe(1);
    expect(book.ocrPages).toBe(0);
    expect(book.paragraphs.map((p) => p.text).join('')).toBe('');
    expect(powershell()).toBe(0);
  }, 30000);
});

describe('σφάλμα εισαγωγής για σκαναρισμένο PDF χωρίς κείμενο', () => {
  it('στα Windows όπως πριν, χωρίς κωδικό', () => {
    const e = scannedNoTextError('win32', true);
    expect(e.message).toBe('Το PDF δεν έχει κείμενο: οι σελίδες του είναι εικόνες (σκαναρισμένο βιβλίο) και το OCR των Windows δεν βρήκε κείμενο σε αυτές.');
    expect(e.errorCode).toBeUndefined();
  });

  it('εκτός Windows: τι λείπει, με κωδικό για ελληνικά / αγγλικά, χωρίς «Windows»', () => {
    const none = scannedNoTextError('linux', false);
    expect(none.errorCode).toBe('scanned-no-reader');
    expect(none.message).toMatch(/αναγνώστη σκαναρισμένων, που δεν είναι εγκατεστημένος/);
    const empty = scannedNoTextError('darwin', true);
    expect(empty.errorCode).toBe('scanned-reader-empty');
    expect(empty.message).toMatch(/ο αναγνώστης σκαναρισμένων δεν βρήκε κείμενο/);
    const macEmpty = scannedNoTextError('darwin', false, true);
    expect(macEmpty.errorCode).toBe('scanned-macos-empty');
    expect(macEmpty.message).toMatch(/το OCR του macOS δεν βρήκε κείμενο/);
    for (const e of [none, empty, macEmpty]) expect(e.message).not.toMatch(/Windows/);
  });
});
