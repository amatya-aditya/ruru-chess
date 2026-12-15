// "Snip" on a text PDF (readPdfClips): when PDF text is unreliable and snips are read from their
// rendered image via the page reader (PP-OCR). Minimal PDFs using standard fonts, with or without an underlying image.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readPdfClips } from '../src/server/books/pdf.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-clips-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

/**
 * Single-page PDF (612 x 792 pt) with Helvetica lines starting at y 680 going down (every 30 pt); `image`: gray
 * 400 x 200 pt image beneath them (x 72-472, y 500-700), like a scan strip with hidden OCR text on top.
 */
function makePdf(name: string, lines: string[], image = false): string {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const text = lines.map((t, i) => `BT /F1 10 Tf 80 ${680 - i * 30} Td (${esc(t)}) Tj ET`).join('\n');
  const ops = `${image ? 'q 400 0 0 200 72 500 cm /Im0 Do Q\n' : ''}${text}`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> /XObject << /Im0 6 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(ops, 'latin1')} >>\nstream\n${ops}\nendstream`,
    `<< /Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 64 >>\nstream\n${'\xc0'.repeat(64)}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const file = path.join(dir, `${name}.pdf`);
  fs.writeFileSync(file, Buffer.from(out, 'latin1'));
  return file;
}

/** page reader "exists" (readPdfClips only checks whether it is present) */
const PACK = {} as never;
const PAGE = [{ page: 1, box: { x: 0, y: 0, w: 1, h: 1 } }];
const read = (file: string, ppocr: unknown = PACK) => readPdfClips(file, PAGE, { diagramNet: null, ppocr: ppocr as never });
const PROSE = ['The attack goes on with a typical sacrifice on the kingside, and Black must find the only defence.', 'Both sides have chances in this sharp position, but the stronger plan is clear.'];

describe('Απόκομμα: πότε το κείμενο του PDF πάει στην άκρη για τον αναγνώστη σελίδων', () => {
  it('κινήσεις με σύμβολα κομματιών χωρίς ToUnicode («Wxe4», «lt:\\e5», «j,f5»): από την εικόνα', async () => {
    const file = makePdf('garbled', [...PROSE, '21.j,xg4 Wxe4 22.Wxe4 fxe4 23.lt:\\e5 j,f5 24.lt:\\xf6 gxf6', '25.Wd2 Wg7 26.j,h6 Wxh6 27.Wxh6 lt:\\g4 28.Wh4 lt:\\e3']);
    expect(await read(file)).toBeNull();
    // (without the page reader, fallback to PDF text, as in book reading)
    expect(await read(file, null)).not.toBeNull();
  });

  it('κρυφό κείμενο OCR πάνω σε εικόνα: και λίγες χαλασμένες κινήσεις (σελίδα ασκήσεων) αρκούν', async () => {
    const lines = ['White to move and win.', '1.Wd2 lt:\\e5 2.j,h6 3.Wg7', 'Black resigned after the queen move.'];
    expect(await read(makePdf('hidden-ocr', lines, true))).toBeNull();
    // (same few moves without an underlying image: keep the PDF text)
    expect(await read(makePdf('few-garbled', lines))).not.toBeNull();
  });

  it('καθαρές κινήσεις πάνω σε εικόνα-φόντο (ψηφιακό βιβλίο) και καθαρή σελίδα: μένει το κείμενο', async () => {
    const clean = ['White to move and win.', '1.Qd2 Ne5 2.Bh6 Bxh6 3.Qxh6 Ng4', 'Black resigned after the queen move.'];
    const book = await read(makePdf('clean-on-image', clean, true));
    expect(book?.paragraphs.map((p) => p.text).join(' ')).toContain('1.Qd2 Ne5 2.Bh6 Bxh6 3.Qxh6 Ng4');
    const page = [...PROSE, '21.Bxg4 Qxe4 22.Qxe4 fxe4 23.Ne5 Bf5 24.Nxf6 gxf6', '25.Qd2 Qg7 26.Bh6 Qxh6 27.Qxh6 Ng4 28.Qh4 Ne3'];
    expect(await read(makePdf('clean', page))).not.toBeNull();
  });
});
