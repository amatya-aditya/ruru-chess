/**
 * Layout tests for native macOS Vision OCR (contributed by R. L.): narrow columns with padded word boxes,
 * preserving inter-word spaces and keeping explicit move-order captions within coordinate margin.
 */
import { describe, expect, it } from 'vitest';
import { ocrItems, pageLines } from '../src/server/books/pdf.ts';
import type { Item } from '../src/server/books/diagrams.ts';

const word = (str: string, x: number, y: number, w: number): Item => ({ str, x, y, w, size: 10, font: 'ocr', systemOcr: true });

describe('εγγενές macOS Vision OCR layout', () => {
  it('διαβάζει στενές στήλες με σειρά στηλών παρά το padding των πλαισίων λέξεων', () => {
    const items: Item[] = [];
    for (let r = 0; r < 24; r++) {
      const y = 600 - r * 12;
      items.push(word(`L${r}a `, 30, y, 42), word(`L${r}b `, 74, y, 42), word(`L${r}c `, 118, y, 42), word(`L${r}d `, 162, y, 31 + (r % 3) * 0.4));
      items.push(word(`R${r}a `, 200 + (r % 3) * 0.4, y, 40), word(`R${r}b `, 244, y, 40), word(`R${r}c `, 288, y, 40));
    }
    const lines = pageLines(items, 1);
    expect(lines.slice(0, 24).every((l) => l.segs.every((s) => s.text.startsWith('L')))).toBe(true);
    expect(lines.slice(24).every((l) => l.segs.every((s) => s.text.startsWith('R')))).toBe(true);
  });

  it('δεν χωρίζει μονόστηλο κείμενο χωρίς επαναλαμβανόμενο δεξί περιθώριο', () => {
    const items: Item[] = [];
    for (let r = 0; r < 24; r++) {
      for (let c = 0; c < 5; c++) items.push(word(`word${r}_${c} `, 30 + c * 65 + (r % 7) * 3, 600 - r * 12, 60));
    }
    expect(pageLines(items, 1)).toHaveLength(24);
  });

  it('`ocrItems`: κρατά ρητή λεζάντα σειράς κίνησης, προσθέτει padding μόνο όταν `padded=true`', () => {
    const line = (texts: string[]) => texts.map((text, i) => ({ text, x: 20 + i * 30, y: 20, w: 28, h: 10 }));
    const frame = { img: { w: 200, h: 200, px: new Uint8Array(0) }, x0: 0, y0: 0, w: 200, h: 200 };
    const mac = ocrItems({ page: 1, w: 200, h: 200, lines: [line(['White', 'to', 'move'])] }, frame, 200, () => true, true);
    expect(mac.map((i) => i.str)).toEqual(['White ', 'to ', 'move ']);
    expect(mac.every((i) => i.systemOcr === true)).toBe(true);
    expect(ocrItems({ page: 1, w: 200, h: 200, lines: [line(['ordinary', 'prose'])] }, frame, 200, () => true, true)).toEqual([]);
    const win = ocrItems({ page: 1, w: 200, h: 200, lines: [line(['1.e4', 'e5'])] }, frame, 200, () => false, false);
    expect(win.map((i) => i.str)).toEqual(['1.e4', 'e5']);
    expect(win.every((i) => i.systemOcr === undefined)).toBe(true);
  });
});
