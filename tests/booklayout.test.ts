// Page layout of scanned pages (`src/server/books/layout.ts`) and line order by its cells (`cellLines`, `pageLines`
// in `src/server/books/pdf.ts`). Synthetic pages and regions: no model needed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { furniture, gaps, layoutCells, layoutInput, place, regionsOf, LAYOUT_CLASSES, LAYOUT_SIDE, type Region } from '../src/server/books/layout.ts';
import { cellLines, pageLines, type LayoutCell } from '../src/server/books/pdf.ts';
import { resolveLayoutModel } from '../src/server/books/ppocr.ts';
import type { Item } from '../src/server/books/diagrams.ts';
import type { Gray } from '../src/server/books/vision.ts';

const TEXT = LAYOUT_CLASSES.indexOf('text');
const TITLE = LAYOUT_CLASSES.indexOf('paragraph_title');
const NUMBER = LAYOUT_CLASSES.indexOf('number');

/** A white page with dark rectangles where the regions are. */
function page(w: number, h: number, regions: Region[]): Gray {
  const px = new Uint8Array(w * h).fill(255);
  for (const [, , x0, y0, x1, y1] of regions) for (let y = y0; y < y1; y++) px.fill(20, y * w + x0, y * w + x1);
  return { w, h, px };
}

describe('layout.ts', () => {
  it('gaps: only inner gaps at least minGap wide', () => {
    expect(
      gaps(
        [
          [0, 10],
          [12, 20],
          [30, 40],
        ],
        0,
        40,
        5,
      ),
    ).toEqual([[20, 30]]);
  });

  it('place: the cut goes where there is least ink, nearest the middle among equals', () => {
    expect(place([5, 5, 5, 5, 5, 0, 5, 5, 5, 5], 2, 8)).toBe(5);
    expect(place(new Array(11).fill(0), 2, 8)).toBe(5);
  });

  it('regionsOf: the first `num` rows with score ≥ 0.45, clamped to the page', () => {
    const dets = [TEXT, 0.9, -5, 10, 120, 50, TITLE, 0.3, 0, 0, 10, 10, TEXT, 0.8, 0, 0, 5, 5];
    expect(regionsOf(dets, 2, 100, 100)).toEqual([[TEXT, 0.9, 0, 10, 100, 50]]);
  });

  it('layoutInput: 480×480 ImageNet-normalised tensor and scale factor back to the page', () => {
    const { image, scale } = layoutInput({ w: 960, h: 1440, px: new Uint8Array(960 * 1440).fill(255) });
    expect(image.length).toBe(3 * LAYOUT_SIDE * LAYOUT_SIDE);
    expect(image[0]).toBeCloseTo((1 - 0.485) / 0.229, 5);
    expect(image[2 * LAYOUT_SIDE * LAYOUT_SIDE]).toBeCloseTo((1 - 0.406) / 0.225, 5);
    expect(Array.from(scale)).toEqual([LAYOUT_SIDE / 1440, LAYOUT_SIDE / 960].map(Math.fround));
  });

  it('furniture: page numbers and running heads by class, and short lines in the top 5%', () => {
    expect(furniture([NUMBER, 0.9, 190, 380, 210, 395], 400)).toBe(true);
    expect(furniture([TITLE, 0.9, 20, 4, 380, 15], 400)).toBe(true);
    expect(furniture([TITLE, 0.9, 20, 40, 380, 60], 400)).toBe(false);
  });

  it('two columns under a title: the title band first, then the left and the right column', () => {
    const regions: Region[] = [
      [TITLE, 0.9, 20, 10, 380, 30],
      [TEXT, 0.9, 20, 40, 180, 280],
      [TEXT, 0.9, 220, 40, 380, 280],
    ];
    expect(layoutCells(regions, page(400, 300, regions))).toEqual([
      [0, 0, 400, 35],
      [0, 35, 200, 300],
      [200, 35, 400, 300],
    ]);
  });

  it('running head and page number stay outside the cells', () => {
    const regions: Region[] = [
      [LAYOUT_CLASSES.indexOf('header'), 0.9, 20, 4, 380, 14],
      [TEXT, 0.9, 20, 40, 180, 360],
      [TEXT, 0.9, 220, 40, 380, 360],
      [NUMBER, 0.9, 190, 380, 210, 395],
    ];
    const cells = layoutCells(regions, page(400, 400, regions));
    expect(cells).toHaveLength(2);
    expect(cells[0][1]).toBeGreaterThanOrEqual(14);
    expect(cells[0][3]).toBeLessThanOrEqual(380);
    expect(layoutCells([[NUMBER, 0.9, 190, 380, 210, 395]], page(400, 400, []))).toEqual([]);
  });
});

/** a word at (x, y) (baseline, y up) */
const word = (str: string, x: number, y: number): Item => ({ str, x, y, w: str.length * 5, size: 10, font: 'ocr' });

describe('cellLines / pageLines with layout cells', () => {
  // two columns with lines at the same heights, a title above them, and a page number under the left column
  const items = [word('Chapter', 150, 780), word('L1', 50, 700), word('R1', 320, 700), word('L2', 60, 680), word('R2', 320, 680), word('12', 200, 20)];
  const cells: LayoutCell[] = [
    { x0: 0, x1: 600, top: 800, bottom: 750 },
    { x0: 0, x1: 300, top: 750, bottom: 40 },
    { x0: 300, x1: 600, top: 750, bottom: 40 },
  ];
  const texts = (ls: ReturnType<typeof cellLines>) => ls.map((l) => l.segs.map((s) => s.text).join(' '));

  it('reading order by cells; the right column moved to the left margin', () => {
    const lines = cellLines(items, 1, cells);
    expect(texts(lines)).toEqual(['Chapter', 'L1', 'L2', '12', 'R1', 'R2']);
    expect(lines.find((l) => l.segs[0].text === 'R1')!.x).toBe(50);
    expect(lines.find((l) => l.segs[0].text === 'L2')!.x).toBe(60);
  });

  it('no gutter found (too few words): without cells the two columns merge, with cells they stay apart', () => {
    expect(texts(pageLines(items, 1))).toContain('L1 R1');
    expect(texts(pageLines(items, 1, 0, undefined, cells))).toEqual(['Chapter', 'L1', 'L2', '12', 'R1', 'R2']);
    // (one cell: as without a layout)
    expect(texts(pageLines(items, 1, 0, undefined, cells.slice(1, 2)))).toContain('L1 R1');
  });

  it('two-page spread: each running head stays at the top of its own page, page numbers at its end', () => {
    const spread = [word('Chapter 1', 100, 790), word('Squares 35', 420, 790), word('Left end.', 50, 60), word('Mamedyarov – Sasikiran', 320, 700), word('34', 150, 20), word('35', 450, 20)];
    const twoPages: LayoutCell[] = [
      { x0: 0, x1: 300, top: 760, bottom: 40 },
      { x0: 300, x1: 600, top: 760, bottom: 40 },
    ];
    expect(texts(cellLines(spread, 1, twoPages))).toEqual(['Chapter 1', 'Left end.', '34', 'Squares 35', 'Mamedyarov – Sasikiran', '35']);
  });

});

describe('resolveLayoutModel', () => {
  const saved = process.env.KNIGHTBASE_LAYOUT_MODEL;
  afterEach(() => {
    if (saved === undefined) delete process.env.KNIGHTBASE_LAYOUT_MODEL;
    else process.env.KNIGHTBASE_LAYOUT_MODEL = saved;
  });

  it('env (file or off) -> ppocr.json `layout` -> the add-on download', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-layout-'));
    try {
      const inPack = path.join(dir, 'layout.onnx');
      const addon = path.join(dir, 'addon.onnx');
      fs.writeFileSync(inPack, 'x');
      delete process.env.KNIGHTBASE_LAYOUT_MODEL;
      expect(resolveLayoutModel(dir, 'layout.onnx', addon)).toBe(inPack);
      // (old pack without `layout`: the add-on, if downloaded)
      expect(resolveLayoutModel(dir, undefined, addon)).toBeUndefined();
      fs.writeFileSync(addon, 'x');
      expect(resolveLayoutModel(dir, undefined, addon)).toBe(addon);
      process.env.KNIGHTBASE_LAYOUT_MODEL = 'off';
      expect(resolveLayoutModel(dir, 'layout.onnx', addon)).toBeUndefined();
      process.env.KNIGHTBASE_LAYOUT_MODEL = inPack;
      expect(resolveLayoutModel(dir, undefined, addon)).toBe(inPack);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
