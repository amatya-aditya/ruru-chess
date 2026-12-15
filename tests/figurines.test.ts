// Piece figurines from glyph shapes (`src/server/books/figurines.ts`), using synthetic lines: rectangles for letters,
// filled shapes for pieces. No OCR model needed: "model characters" are supplied manually.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  analyseLine,
  decideFigurines,
  figChar,
  figHint,
  glyphsOf,
  isDotLine,
  lineText,
  lineWords,
  moveDots,
  FIG_HINT_BASE,
  FIG_HINT_SLOTS,
  FIG_LONE,
  FIG_LONE_HINT_BASE,
  LONE,
  type Cand,
  type PLine,
  type RecChar,
} from '../src/server/books/figurines.ts';
import { resolveFigModel } from '../src/server/books/ppocr.ts';
import { parseBook, type BookParagraph } from '../src/core/bookparse.ts';
import type { Gray } from '../src/server/books/vision.ts';

const H = 48;
const BASE = 37; // baseline
const LAG = (0.35 * 8 * H) / 48; // rightmost position output by the model for each character

type Kind = 'tall' | 'low' | 'dot' | 'bigdot' | 'wide' | 'knight' | 'bishop' | 'bold';
const SIZE: Record<Kind, [number, number]> = { tall: [12, 28], low: [14, 19], dot: [4, 4], bigdot: [11, 11], wide: [24, 28], knight: [28, 30], bishop: [28, 30], bold: [14, 28] };

/** Line of shapes; `gap` is the spacing before each one. Returns the image and the center of each shape. */
function drawLine(items: Array<[Kind, number]>): { c: Gray; mid: number[]; x0: number[]; x1: number[] } {
  const w = items.reduce((s, [k, gap]) => s + gap + SIZE[k][0], 0) + 6;
  const c: Gray = { w, h: H, px: new Uint8Array(w * H).fill(255) };
  const set = (x: number, y: number) => (c.px[y * w + x] = 0);
  const mid: number[] = [];
  const x0s: number[] = [];
  const x1s: number[] = [];
  let x = 0;
  for (const [k, gap] of items) {
    x += gap;
    const [gw, gh] = SIZE[k];
    const top = BASE - gh + 1;
    for (let dy = 0; dy < gh; dy++)
      for (let dx = 0; dx < gw; dx++) {
        const t = k === 'bold' ? 6 : k === 'wide' ? 4 : 3;
        let ink: boolean;
        if (k === 'dot' || k === 'bigdot') ink = true;
        else if (k === 'knight') ink = !(dx < 10 && dy < 10) && !(dx >= 12 && dx < 20 && dy >= 14 && dy < 22);
        else if (k === 'bishop') ink = Math.abs(dx - 13.5) * (gh / 14) <= dy + 1;
        else ink = dx < t || dx >= gw - t || dy < t || dy >= gh - t; // hollow frame with thickness t
        if (ink) set(x + dx, top + dy);
      }
    mid.push(x + (gw - 1) / 2);
    x0s.push(x);
    x1s.push(x + gw - 1);
    x += gw;
  }
  return { c, mid, x0: x0s, x1: x1s };
}

/** model characters: [char, shapeIndex or -1 for space, confidence] */
function chars(c: Gray, mid: number[], spec: Array<[string, number, number?]>): RecChar[] {
  let lastX = 0;
  return spec.map(([ch, i, p]) => {
    if (i >= 0) lastX = (mid[i] + LAG) / c.w;
    return { ch, x: i >= 0 ? lastX : lastX + 6 / c.w, p: p ?? 0.99 };
  });
}

// "1.♘f3 d5": 0 '1', 1 '.', 2 knight, 3 'f', 4 '3', 5 'd', 6 '5'
const MOVE_LINE: Array<[Kind, number]> = [['tall', 4], ['dot', 3], ['knight', 5], ['tall', 4], ['tall', 3], ['tall', 16], ['tall', 3]];
const BOX = { x0: 100, y0: 200, x1: 0, y1: 0 };

function moveLine(piece: Kind, read: [string, number] | null, page = 1, line = 0, after = 'f3') {
  const items = MOVE_LINE.map((it, i) => (i === 2 ? ([piece, it[1]] as [Kind, number]) : it));
  const { c, mid, x0, x1 } = drawLine(items);
  const spec: Array<[string, number, number?]> = [['1', 0], ['.', 1]];
  if (read) spec.push([read[0], 2, read[1]]);
  spec.push([after[0], 3], [after[1], 4], [' ', -1], ['d', 5], ['5', 6]);
  return { ...analyseLine(c, chars(c, mid, spec), { ...BOX, x1: BOX.x0 + c.w, y1: BOX.y0 + H }, 44, page, line), x0, x1 };
}

describe('figurines: γλύφοι και στοίχιση', () => {
  it('χωρίζει τη γραμμή σε γλύφους, ενώνει την τελεία του i και μετρά το πάχος γραμμής', () => {
    // 'tall', 'low' with dot above (i), bold
    const { c } = drawLine([['tall', 4], ['low', 4], ['bold', 4], ['tall', 4]]);
    for (let y = 8; y < 12; y++) for (let x = 25; x < 29; x++) c.px[y * c.w + x] = 0; // dot above the second one
    const { glyphs, em } = glyphsOf(c, 44);
    expect(glyphs).toHaveLength(4);
    expect(glyphs[1].y0).toBe(8); // the dot became part of the glyph
    expect(em).toBeCloseTo(1.25 * 28, 5);
    expect(glyphs[0].sw).toBeGreaterThan(2);
    expect(glyphs[0].sw).toBeLessThan(4);
    expect(glyphs[2].sw).toBeGreaterThan(5);
  });

  it('ομοιόμορφο απόκομμα: κανένας γλύφος', () => {
    expect(glyphsOf({ w: 60, h: H, px: new Uint8Array(60 * H).fill(250) }, 44).glyphs).toHaveLength(0);
  });

  it('`baseEm`: το μέγεθος των γραμμάτων από τους γλύφους στη γραμμή βάσης, χωρίς τις παρενθέσεις («2.♔f3 (2.♔g2 g4)»)', () => {
    // letters 28, three king figurines 34 (with cross), two parentheses 36 descending 8 below the baseline
    const w = 340;
    const c: Gray = { w, h: H, px: new Uint8Array(w * H).fill(255) };
    let x = 4;
    const shape = (gw: number, gh: number, below: number, solid: boolean) => {
      const y0 = BASE + below - gh + 1;
      for (let dy = 0; dy < gh; dy++) for (let dx = 0; dx < gw; dx++) if (solid || dx < 3 || dx >= gw - 3 || dy < 3 || dy >= gh - 3) c.px[(y0 + dy) * w + x + dx] = 0;
      x += gw + 4;
    };
    const letters = (n: number) => {
      for (let i = 0; i < n; i++) shape(12, 28, 0, false);
    };
    const king = () => shape(28, 34, 0, true);
    const paren = () => shape(4, 36, 8, true);
    letters(1), king(), letters(5), king(), letters(2), paren(), letters(1), king(), letters(4), paren();
    const { glyphs, em, baseEm } = glyphsOf(c, 60);
    expect(glyphs).toHaveLength(18);
    expect(em).toBeCloseTo(1.25 * 36, 5);
    expect(baseEm).toBeCloseTo(1.25 * 34, 5);
  });

  it('`figEm`: το μέγεθος της γραμμής χωρίς τους υποψήφιους, όταν τα σύμβολα κομματιών είναι πιο ψηλά από τα γράμματα («3.♗b5 ♗d7»)', () => {
    // γράμματα και ψηφία 28, δύο σύμβολα αξιωματικού 34 που το μοντέλο παρέλειψε: το `em` βγαίνει από τα σύμβολα, το
    // `figEm` από τα γράμματα
    const w = 260;
    const c: Gray = { w, h: H, px: new Uint8Array(w * H).fill(255) };
    const mid: number[] = [];
    let x = 4;
    const shape = (gw: number, gh: number, solid: boolean, gap = 4) => {
      const y0 = BASE - gh + 1;
      for (let dy = 0; dy < gh; dy++) for (let dx = 0; dx < gw; dx++) if (solid || dx < 3 || dx >= gw - 3 || dy < 3 || dy >= gh - 3) c.px[(y0 + dy) * w + x + dx] = 0;
      mid.push(x + (gw - 1) / 2);
      x += gw + gap;
    };
    const letter = (gap?: number) => shape(12, 28, false, gap);
    const bishop = () => shape(28, 34, true);
    // 0 '3', 1 '.', 2 αξιωματικός, 3 'b', 4 '5', 5 αξιωματικός, 6 'd', 7 '7'
    letter(), shape(4, 4, true), bishop(), letter(), letter(16), bishop(), letter(), letter();
    const { l, cands } = analyseLine(c, chars(c, mid, [['3', 0], ['.', 1], ['b', 3], ['5', 4], [' ', -1], ['d', 6], ['7', 7]]), { ...BOX, x1: BOX.x0 + w, y1: BOX.y0 + H }, 44, 1, 0);
    expect(cands.map((k) => k.glyph)).toEqual([2, 5]);
    expect(l.em).toBeCloseTo(1.25 * 34, 5);
    expect(l.figEm).toBeCloseTo(1.25 * 28, 5);
    // (γραμμή χωρίς υποψήφιους, «and He»: κανένα)
    const p = drawLine([['tall', 4], ['tall', 3], ['tall', 3], ['wide', 16], ['tall', 3]]);
    const prose = analyseLine(p.c, chars(p.c, p.mid, [['a', 0], ['n', 1], ['d', 2], [' ', -1], ['H', 3], ['e', 4]]), BOX, 44, 1, 7);
    expect(prose.cands).toHaveLength(0);
    expect(prose.l.figEm).toBeUndefined();
  });

  it('το σύμβολο που το μοντέλο παρέλειψε μένει χωρίς χαρακτήρα και γίνεται υποψήφιος-σπόρος', () => {
    const { l, cands } = moveLine('knight', null);
    expect(Array.from(l.assign)).toEqual([0, 1, 3, 4, -1, 5, 6]);
    expect(l.glyphs[2].chars).toEqual([]);
    expect(cands).toHaveLength(1);
    expect(cands[0]).toMatchObject({ glyph: 2, span: 1, ch: '', p: 0, move: true });
  });

  it('ψεύτικος χαρακτήρας πάνω στο σύμβολο: υποψήφιος με τη σιγουριά του', () => {
    const { cands } = moveLine('knight', ['2', 0.4]);
    expect(cands).toHaveLength(1);
    expect(cands[0]).toMatchObject({ glyph: 2, ch: '2', move: true });
    expect(cands[0].p).toBeCloseTo(0.4, 5);
  });

  it('σύμβολο κολλημένο στις έντονες τελείες του «1...»: υποψήφιος', () => {
    // «1...♗e4»: 0 '1', 1–3 τελείες μεγαλύτερες από ένα τέταρτο του em, 4 αξιωματικός σχεδόν χωρίς κενό, 5 'e', 6 '4'
    const { c, mid } = drawLine([['tall', 4], ['bigdot', 3], ['bigdot', 3], ['bigdot', 3], ['bishop', 3], ['low', 4], ['tall', 3]]);
    const cands = analyseLine(c, chars(c, mid, [['1', 0], ['.', 1], ['.', 2], ['.', 3], ['e', 5], ['4', 6]]), BOX, 44, 1, 0).cands;
    expect(cands.map((x) => x.glyph)).toEqual([4]);
    // (το ίδιο σχήμα κολλημένο σε γράμμα, «a♗e4», δεν αρχίζει λέξη)
    const w = drawLine([['tall', 4], ['low', 3], ['bishop', 3], ['low', 4], ['tall', 3]]);
    expect(analyseLine(w.c, chars(w.c, w.mid, [['b', 0], ['a', 1], ['e', 3], ['4', 4]]), BOX, 44, 1, 1).cands).toHaveLength(0);
  });

  it('γλύφος που δεν ακολουθείται από κίνηση δεν είναι υποψήφιος', () => {
    expect(moveLine('knight', null, 1, 0, 'or').cands).toHaveLength(0);
  });

  it('κίνηση κομμένη στο τέλος της γραμμής («28.♘» / «e4», «2.♘f» / «3»): υποψήφιος χωρίς κίνηση, σύμβολο αν μοιάζει με ομάδα', () => {
    // "28.♘": 0 '2', 1 '8', 2 '.', 3 knight misread by the model as "2"
    const a = drawLine([['tall', 4], ['tall', 3], ['dot', 3], ['knight', 5]]);
    const end = analyseLine(a.c, chars(a.c, a.mid, [['2', 0], ['8', 1], ['.', 2], ['2', 3]]), BOX, 44, 1, 5).cands;
    expect(end).toHaveLength(1);
    expect(end[0]).toMatchObject({ glyph: 3, ch: '2', move: false });
    // "2.♘f": the file on this line, its rank on the next
    const b = drawLine([['tall', 4], ['dot', 3], ['knight', 5], ['tall', 4]]);
    const file = analyseLine(b.c, chars(b.c, b.mid, [['2', 0], ['.', 1], ['f', 3]]), BOX, 44, 1, 6).cands;
    expect(file).toHaveLength(1);
    expect(file[0]).toMatchObject({ glyph: 2, move: false });
    // lone figurine alongside a seed cluster (unread figurines before a move)
    const { cluster } = decideFigurines([...moveLine('knight', null, 1, 0).cands, ...moveLine('knight', ['2', 0.4], 1, 1).cands, ...end, ...file]);
    expect(cluster[0]).toBeGreaterThanOrEqual(0);
    expect([cluster[2], cluster[3]]).toEqual([cluster[0], cluster[0]]);
    expect(Array.from(decideFigurines([...end, ...file]).cluster)).toEqual([-1, -1]);
    // word at the end of a prose line ("and He"): no
    const c = drawLine([['tall', 4], ['tall', 3], ['tall', 3], ['wide', 16], ['tall', 3]]);
    expect(analyseLine(c.c, chars(c.c, c.mid, [['a', 0], ['n', 1], ['d', 2], [' ', -1], ['H', 3], ['e', 4]]), BOX, 44, 1, 7).cands).toHaveLength(0);
    // full move at the end ("2.♘d7", wide "d"): the "d" before "7" is not a candidate, only the figurine
    const d = drawLine([['tall', 4], ['dot', 3], ['knight', 5], ['wide', 10], ['tall', 3]]);
    const whole = analyseLine(d.c, chars(d.c, d.mid, [['2', 0], ['.', 1], ['d', 3], ['7', 4]]), BOX, 44, 1, 8).cands;
    expect(whole.map((k) => [k.glyph, k.move])).toEqual([[2, true]]);
  });
});

describe('figurines: απόφαση σε όλο το βιβλίο', () => {
  const book = (): Cand[] => [
    ...moveLine('knight', null, 1, 0).cands, // 0 seed
    ...moveLine('knight', ['2', 0.4], 1, 1).cands, // 1 seed
    ...moveLine('knight', ['2', 0.97], 1, 2).cands, // 2 "read" but same shape
    ...moveLine('bishop', null, 2, 0).cands, // 3
    ...moveLine('bishop', null, 2, 1).cands, // 4
    // letter ("N" in a letter-notation book) twice read with low confidence: forms a seed cluster, but almost always read identically
    ...moveLine('wide', ['N', 0.5], 3, 0).cands, // 5
    ...moveLine('wide', ['N', 0.6], 3, 1).cands, // 6
    ...[2, 3, 4, 5].flatMap((ln) => moveLine('wide', ['N', 0.99], 3, ln).cands), // 7–10
  ];

  it('ομάδες σχήματος: ίδιο σύμβολο ίδια ομάδα, γράμμα έξω', () => {
    const cands = book();
    expect(cands).toHaveLength(11);
    const { cluster, clusters } = decideFigurines(cands);
    expect(clusters).toBe(2);
    expect(Array.from(cluster)).toEqual([0, 0, 0, 1, 1, -1, -1, -1, -1, -1, -1]);
  });

  it('μοναχικός σπόρος: σύμβολο χωρίς ομάδα', () => {
    const cands = [...moveLine('knight', null, 1, 0).cands, ...moveLine('knight', null, 1, 1).cands, ...moveLine('bishop', null, 2, 0).cands];
    const { cluster, clusters } = decideFigurines(cands);
    expect(clusters).toBe(1);
    expect(Array.from(cluster)).toEqual([0, 0, LONE]);
    expect(figChar(LONE)).toBe(FIG_LONE);
  });

  it('κεφαλαίο εκτός [KQRBN] («E» πάνω σε Πύργο) κρατιέται ως ομάδα συμβόλου, ενώ τα [KQRBNa-hx] απορρίπτονται', () => {
    const cands: Cand[] = [
      // Rook figurine frequently read by the model with high confidence as "E"
      ...moveLine('bishop', ['E', 0.5], 1, 0).cands,
      ...moveLine('bishop', ['E', 0.6], 1, 1).cands,
      ...[2, 3, 4, 5].flatMap((ln) => moveLine('bishop', ['E', 0.99], 1, ln).cands),
      // valid move letters ("R", "d", "x"): must still be rejected as letters
      ...moveLine('wide', ['R', 0.5], 2, 0).cands,
      ...moveLine('wide', ['R', 0.6], 2, 1).cands,
      ...[2, 3, 4, 5].flatMap((ln) => moveLine('wide', ['R', 0.99], 2, ln).cands),
      ...moveLine('knight', ['d', 0.5], 3, 0).cands,
      ...moveLine('knight', ['d', 0.6], 3, 1).cands,
      ...[2, 3, 4, 5].flatMap((ln) => moveLine('knight', ['d', 0.99], 3, ln).cands),
    ];
    const { cluster, clusters } = decideFigurines(cands);
    expect(clusters).toBe(1);
    expect(Array.from(cluster.slice(0, 6))).toEqual([0, 0, 0, 0, 0, 0]);
    expect(Array.from(cluster.slice(6, 12))).toEqual([-1, -1, -1, -1, -1, -1]);
    expect(Array.from(cluster.slice(12, 18))).toEqual([-1, -1, -1, -1, -1, -1]);
  });

  it('σπασμένο σύμβολο (span >= 2) που εμφανίζεται 1 φορά μένει LONE αν δεν έχει υπο-σύμβολα (Snip), αλλιώς κερδίζει το υπο-σύμβολο', () => {
    const vecA = moveLine('knight', null, 1, 0).cands[0].vec;
    const vecB = moveLine('bishop', null, 1, 1).cands[0].vec;
    // only 1 occurrence (span = 2) with no sub-figurine in cluster -> kept as LONE
    const soloSplit: Cand[] = [
      { page: 0, line: 0, glyph: 2, span: 2, vec: vecA, ch: '', p: 0, move: true },
    ];
    expect(Array.from(decideFigurines(soloSplit).cluster)).toEqual([LONE]);
    // when a sub-part is already a figurine, the merged span=2 LONE is rejected
    const withPart: Cand[] = [
      { page: 0, line: 0, glyph: 2, span: 1, vec: vecB, ch: '', p: 0, move: true },
      { page: 0, line: 1, glyph: 2, span: 1, vec: vecB, ch: '', p: 0, move: true },
      { page: 0, line: 0, glyph: 2, span: 2, vec: vecA, ch: '', p: 0, move: true },
    ];
    expect(Array.from(decideFigurines(withPart).cluster)).toEqual([0, 0, -1]);
  });
});

describe('figurines: κείμενο και λέξεις', () => {
  const N = figChar(0);

  it('γράφει το σύμβολο στη θέση του, με την τελεία του αριθμού πριν', () => {
    const { l } = moveLine('knight', ['2', 0.4]);
    expect(lineText(l)).toBe('1.2f3 d5');
    expect(lineText(l, new Map([[2, N]]))).toBe(`1.${N}f3 d5`);
    // the model omitted it completely
    expect(lineText(moveLine('knight', null).l, new Map([[2, N]]))).toBe(`1.${N}f3 d5`);
  });

  it('η τελεία που η στοίχιση έδωσε στο σύμβολο μένει πριν από αυτό', () => {
    // "1♘f3": without a dot glyph, the model writes "1.f3" with the dot on top of the figurine
    const { c, mid } = drawLine([['tall', 4], ['knight', 8], ['tall', 4], ['tall', 3]]);
    const { l } = analyseLine(c, chars(c, mid, [['1', 0], ['.', 1], ['f', 2], ['3', 3]]), BOX, 44, 1, 0);
    expect(lineText(l, new Map([[1, N]]))).toBe(`1.${N}f3`);
  });

  it('η στήλη που η στοίχιση έδωσε στο σύμβολο μένει όταν ακολουθεί ψηφίο σειράς («f3» ενωμένο σε έναν γλύφο)', () => {
    // "1.♘f3 d5" with "f" stuck to "3": the model reads "f3" without the figurine, and alignment assigns "f" to
    // the figurine and "3" to the joined glyph; without "f" the move would be "♘3"
    const { c, mid } = drawLine([['tall', 4], ['dot', 3], ['knight', 5], ['wide', 4], ['tall', 16], ['tall', 3]]);
    const { l } = analyseLine(c, chars(c, mid, [['1', 0], ['.', 1], ['f', 2], ['3', 3], [' ', -1], ['d', 4], ['5', 5]]), BOX, 44, 1, 0);
    expect(l.assign[2]).toBe(2);
    expect(lineText(l, new Map([[2, N]]))).toBe(`1.${N}f3 d5`);
    // the figurine read as a letter ("1.ef3"): a letter follows, not a digit, and "e" is dropped as before
    expect(lineText(moveLine('knight', ['e', 0.6]).l, new Map([[2, N]]))).toBe(`1.${N}f3 d5`);
  });

  it('το γράμμα πάνω στο σύμβολο φεύγει όταν μετά το ψηφίο έρχεται τετράγωνο («31.♘1d2», «♘1xd2»: σειρά αφετηρίας)', () => {
    // the model read the figurine as "g": if kept, the move would become "♘g1d2" and the line would break there
    const { c, mid } = drawLine([['tall', 4], ['dot', 3], ['knight', 5], ['tall', 4], ['tall', 4], ['tall', 3]]);
    const { l } = analyseLine(c, chars(c, mid, [['1', 0], ['.', 1], ['g', 2], ['1', 3], ['d', 4], ['2', 5]]), BOX, 44, 1, 0);
    expect(lineText(l, new Map([[2, N]]))).toBe(`1.${N}1d2`);
    const x = drawLine([['tall', 4], ['dot', 3], ['knight', 5], ['tall', 4], ['low', 4], ['tall', 4], ['tall', 3]]);
    const lx = analyseLine(x.c, chars(x.c, x.mid, [['1', 0], ['.', 1], ['g', 2], ['1', 3], ['x', 4], ['d', 5], ['2', 6]]), BOX, 44, 1, 0).l;
    expect(lineText(lx, new Map([[2, N]]))).toBe(`1.${N}1xd2`);
  });

  it('το κενό που το μοντέλο έγραψε πριν από το σύμβολο της προαγωγής πάει μετά από αυτό («h1= 6.f7» → «h1=♕ 6.f7»)', () => {
    const Q = figChar(1);
    const R = figChar(2);
    // "h1=♕ 6.f7": 0 'h', 1 '1', 2 '=', 3 queen, 4 '6', 5 '.', 6 'f', 7 '7'; the model reads "h1= 6.f7"
    const p = drawLine([['tall', 4], ['tall', 3], ['low', 3], ['knight', 3], ['tall', 16], ['dot', 3], ['tall', 4], ['tall', 3]]);
    const prom = analyseLine(p.c, chars(p.c, p.mid, [['h', 0], ['1', 1], ['=', 2], [' ', -1], ['6', 4], ['.', 5], ['f', 6], ['7', 7]]), BOX, 44, 1, 0).l;
    expect(prom.assign[4]).toBe(4);
    expect(lineText(prom, new Map([[3, Q]]))).toBe(`h1=${Q} 6.f7`);
    // "e8=♕ ♖xe8" read as "e8= xe8": the space between the two figurines
    const q = drawLine([['tall', 4], ['tall', 3], ['low', 3], ['knight', 3], ['bishop', 16], ['low', 3], ['tall', 3], ['tall', 3]]);
    const two = analyseLine(q.c, chars(q.c, q.mid, [['e', 0], ['8', 1], ['=', 2], [' ', -1], ['x', 5], ['e', 6], ['8', 7]]), BOX, 44, 1, 0).l;
    expect(lineText(two, new Map([[3, Q], [4, R]]))).toBe(`e8=${Q} ${R}xe8`);
    // book space between the number and the figurine ("7. ♘f3"): the figurine stays after the space
    const m = drawLine([['tall', 4], ['dot', 3], ['knight', 14], ['tall', 4], ['tall', 3]]);
    const spaced = analyseLine(m.c, chars(m.c, m.mid, [['7', 0], ['.', 1], [' ', -1], ['f', 3], ['3', 4]]), BOX, 44, 1, 0).l;
    expect(lineText(spaced, new Map([[2, Q]]))).toBe(`7.${Q}f3`);
  });

  it('διορθώσεις γύρω από το σύμβολο: κενό πριν από την κίνηση, «cl» = c1', () => {
    const items: Array<[Kind, number]> = [['knight', 4], ['low', 4], ['tall', 3]];
    const { c, mid } = drawLine(items);
    const spaced = analyseLine(c, chars(c, mid, [['2', 0, 0.4], [' ', -1], ['c', 1], ['7', 2]]), BOX, 44, 1, 0).l;
    expect(lineText(spaced, new Map([[0, N]]))).toBe(`${N}c7`);
    const ell = analyseLine(c, chars(c, mid, [['c', 1], ['l', 2]]), BOX, 44, 1, 0).l;
    expect(lineText(ell, new Map([[0, N]]))).toBe(`${N}c1`);
  });

  it('το κενό ανάμεσα στον αριθμό κίνησης και το σύμβολο φεύγει', () => {
    // "7. ♘f3": the model outputs a space where it failed to read the figurine
    const { c, mid } = drawLine(MOVE_LINE);
    const { l } = analyseLine(c, chars(c, mid, [['7', 0], ['.', 1], [' ', -1], ['f', 3], ['3', 4], [' ', -1], ['d', 5], ['5', 6]]), BOX, 44, 1, 0);
    expect(lineText(l, new Map([[2, N]]))).toBe(`7.${N}f3 d5`);
  });

  it('γράμμα που ο αναγνώστης έχασε μαζί με το κενό πριν από αυτό («♘db6 Now, le» → «♘db6ow, le»): το κενό μένει', () => {
    // 0 knight, 1 'd', 2 'b', 3 '6', 4 'N' without a char, 5 'o', 6 'w', and after a word space 7 'l', 8 'e'
    const spec: Array<[string, number]> = [['d', 1], ['b', 2], ['6', 3], ['o', 5], ['w', 6], [' ', -1], ['l', 7], ['e', 8]];
    const line = (gap: number, lost: Kind = 'tall') => {
      const { c, mid } = drawLine([['knight', 4], ['tall', 3], ['tall', 3], ['tall', 3], [lost, gap], ['low', 3], ['wide', 3], ['tall', 16], ['low', 3]]);
      return (sp: Array<[string, number]>) => analyseLine(c, chars(c, mid, sp), BOX, 44, 1, 0).l;
    };
    const fig = new Map([[0, N]]);
    const wide = line(16);
    expect(lineText(wide(spec), fig)).toBe(`${N}db6 ow le`);
    // the reader kept the space: a single one
    expect(lineText(wide([...spec.slice(0, 3), [' ', -1], ...spec.slice(3)]), fig)).toBe(`${N}db6 ow le`);
    // letter spacing within the same word: no space
    expect(lineText(line(3)(spec), fig)).toBe(`${N}db6ow le`);
    // gap below 3/4 of the line's word space ("16.♘", "10...O-O"; here 10 px vs 17): no space
    expect(lineText(line(9)(spec), fig)).toBe(`${N}db6ow le`);
    // line with no space from the reader: no word-space reference, no space
    expect(lineText(wide(spec.slice(0, 5)), fig)).toBe(`${N}db6ow`);
    // reader space between slightly separated letters: the line reference comes out small, and the gap (here 5 px,
    // 0.13 em) also requires 0.2 em
    expect(lineText(line(4)([['d', 1], [' ', -1], ['b', 2], ['6', 3], ['o', 5], ['w', 6], ['l', 7], ['e', 8]]), fig)).toBe(`${N}d b6owle`);
    // dot after a word space: not a letter
    expect(lineText(line(16, 'dot')(spec), fig)).toBe(`${N}db6ow le`);
    // the character's glyph starts before the glyph without a char ("Chapter Guide": the "p" stuck to the
    // underline spans the full width of the line): no space
    const under = wide(spec);
    under.glyphs[5].x0 = 0;
    expect(lineText(under, fig)).toBe(`${N}db6ow le`);
    // reader space with no ink gap (overlapping glyphs on a noise line): not a valid reference
    const noise = wide(spec);
    noise.glyphs[7].x0 = noise.glyphs[6].x1 - 2;
    expect(lineText(noise, fig)).toBe(`${N}db6ow le`);
    // and without a figurine before it: "e4 Now is" -> "e4 ow is"
    const { c, mid } = drawLine([['low', 4], ['tall', 3], ['tall', 16], ['low', 3], ['wide', 3], ['tall', 16], ['low', 3]]);
    const e4 = analyseLine(c, chars(c, mid, [['e', 0], ['4', 1], ['o', 3], ['w', 4], [' ', -1], ['i', 5], ['s', 6]]), BOX, 44, 1, 0).l;
    expect(lineText(e4)).toBe('e4 ow is');
  });

  it('λέξεις με τη θέση τους στη σελίδα και το πάχος των γραμμάτων', () => {
    const { l, x0, x1 } = moveLine('knight', null);
    const words = lineWords(l, new Map([[2, N]]));
    expect(words.map((w) => w.text)).toEqual([`1.${N}f3`, 'd5']);
    expect(words[0].x0).toBe(BOX.x0 + x0[0]);
    expect(words[0].x1).toBe(BOX.x0 + x1[4] + 1);
    expect(words[0].y0).toBe(BOX.y0 + BASE - 30 + 1); // the height of the figurine
    expect(words[1].x0).toBe(BOX.x0 + x0[5]);
    expect(words[1].sw).toBeGreaterThan(2);
    expect(words[1].sw).toBeLessThan(4);
  });

  it('το πάχος χωρίς τον αριθμό κίνησης («swMove»): έντονο «7...♘e7» με λεπτά 7· όχι σε αριθμό χωρίς τελεία ή μόνο αριθμό', () => {
    // 0 '7' λεπτό, 1-3 τελείες, 4 ίππος, 5 'e' έντονο, 6 '7' λεπτό· κενό, 7-8 '11'· κενό, 9-10 '12', 11 τελεία
    const { c, mid } = drawLine([
      ['tall', 4], ['dot', 3], ['dot', 3], ['dot', 3], ['knight', 4], ['bold', 4], ['tall', 3],
      ['tall', 16], ['tall', 3],
      ['tall', 16], ['tall', 3], ['dot', 3],
    ]);
    const spec: Array<[string, number]> = [
      ['7', 0], ['.', 1], ['.', 2], ['.', 3], ['e', 5], ['7', 6], [' ', -1], ['1', 7], ['1', 8], [' ', -1], ['1', 9], ['2', 10], ['.', 11],
    ];
    const { l } = analyseLine(c, chars(c, mid, spec), { ...BOX, x1: BOX.x0 + c.w, y1: BOX.y0 + H }, 44, 1, 0);
    const words = lineWords(l, new Map([[4, N]]));
    expect(words.map((w) => w.text)).toEqual([`7...${N}e7`, '11', '12.']);
    // όλοι οι γλύφοι: ο διάμεσος των 7, e, 7 είναι ένα λεπτό 7· χωρίς τον αριθμό, e και 7: το e
    expect(words[0].sw).toBeLessThan(4);
    expect(words[0].swMove).toBeGreaterThan(5);
    expect(words[1].swMove).toBeUndefined();
    expect(words[2].swMove).toBeUndefined();
    expect(words[2].sw).toBeGreaterThan(2);
    expect(words[2].sw).toBeLessThan(4);
  });

  it('ψηφίο αριθμού κίνησης πριν από τελεία ή αποσιωπητικά («14.c1», «1...e5») δεν γίνεται ποτέ υποψήφιο figurine, ενώ το σύμβολο μετά την τελεία ναι', () => {
    // "14.c1" with "4" as wide as a piece figurine: after starts with "." so it is rejected
    const { c, mid } = drawLine([['tall', 8], ['wide', 4], ['dot', 4], ['low', 4], ['tall', 3]]);
    const { cands } = analyseLine(c, chars(c, mid, [['1', 0], ['4', 1, 0.5], ['.', 2], ['c', 3], ['1', 4]]), BOX, 44, 1, 0);
    expect(cands.some((x) => x.glyph === 1)).toBe(false);
    // and before ellipsis ("4…e5")
    const { c: c2, mid: mid2 } = drawLine([['wide', 4], ['dot', 4], ['low', 4], ['tall', 3]]);
    const { cands: cands2 } = analyseLine(c2, chars(c2, mid2, [['4', 0, 0.5], ['…', 1], ['e', 2], ['5', 3]]), BOX, 44, 1, 0);
    expect(cands2.some((x) => x.glyph === 0)).toBe(false);
    // positive: an actual piece figurine AFTER the dot ("1.♘f3") is still detected normally
    const { cands: ok } = moveLine('knight', null);
    expect(ok.some((x) => x.glyph === 2 && x.span === 1)).toBe(true);
  });
});

describe('figurines: τα αποσιωπητικά της κίνησης του Μαύρου («3 … f5»)', () => {
  /** Page with lines (`drawLine` snips) at given positions, and 5×5 dots on the baseline. */
  function page(parts: Array<{ items: Array<[Kind, number]>; x: number; text: string }>, dots: number[]): { img: Gray; lines: PLine[] } {
    const img: Gray = { w: 420, h: 100, px: new Uint8Array(420 * 100).fill(255) };
    const Y = 20;
    const lines: PLine[] = [];
    for (const part of parts) {
      const { c, mid } = drawLine(part.items);
      for (let y = 0; y < c.h; y++) img.px.set(c.px.subarray(y * c.w, (y + 1) * c.w), (Y + y) * img.w + part.x);
      const spec = [...part.text].map((ch, i) => [ch, i] as [string, number]);
      lines.push(analyseLine(c, chars(c, mid, spec), { x0: part.x, y0: Y, x1: part.x + c.w, y1: Y + c.h }, 44, 1, lines.length).l);
    }
    for (const x of dots) for (let y = Y + BASE - 4; y <= Y + BASE; y++) for (let k = 0; k < 5; k++) img.px[y * img.w + x + k] = 0;
    return { img, lines };
  }
  const NUM = { items: [['tall', 4]] as Array<[Kind, number]>, x: 10, text: '3' };
  const MOVE = { items: [['tall', 4], ['tall', 3]] as Array<[Kind, number]>, x: 300, text: 'f5' };

  it('βρίσκει τις κουκκίδες στο κενό ανάμεσα στον αριθμό και την κίνηση', () => {
    const { img, lines } = page([NUM, MOVE], [120, 135, 150]);
    const found = moveDots(img, lines, 1);
    expect(found).toHaveLength(1);
    expect(lineText(found[0])).toBe('…');
    expect(found[0].em).toBe(lines[0].em);
    expect(found[0].box.x0).toBeGreaterThanOrEqual(116);
    expect(found[0].box.x1).toBeLessThanOrEqual(160);
    const [w] = lineWords(found[0]);
    expect(w.text).toBe('…');
    expect(w.y1).toBe(20 + BASE + 1); // on the baseline, like the number
  });

  it('χωρίς κουκκίδες, με άλλο κείμενο δεξιά ή με λεκέ στο κενό: τίποτα', () => {
    const plain = page([NUM, MOVE], []);
    expect(moveDots(plain.img, plain.lines, 1)).toHaveLength(0);
    const prose = page([NUM, { ...MOVE, text: 'or' }], [120, 135, 150]);
    expect(moveDots(prose.img, prose.lines, 1)).toHaveLength(0);
    const stain = page([NUM, MOVE], [120, 135, 150]);
    for (let y = 30; y < 50; y++) for (let x = 200; x < 220; x++) stain.img.px[y * stain.img.w + x] = 0;
    expect(moveDots(stain.img, stain.lines, 1)).toHaveLength(0);
  });

  it('κουκκίδες που βρήκε ο εντοπισμός: γραμμή «…» ό,τι κι αν διάβασε το μοντέλο', () => {
    const { img } = page([], [120, 135, 150]);
    const box = { x0: 114, y0: 44, x1: 162, y1: 64 };
    const c: Gray = { w: 48, h: 20, px: new Uint8Array(48 * 20) };
    for (let y = 0; y < 20; y++) c.px.set(img.px.subarray((44 + y) * img.w + 114, (44 + y) * img.w + 162), y * 48);
    expect(isDotLine(analyseLine(c, [{ ch: '●', x: 0.5, p: 0.4 }], box, 19, 1, 0).l)).toBe(true);
    // from the shape, regardless of what the text says
    expect(isDotLine(analyseLine(c, [{ ch: '0', x: 0.3, p: 0.9 }, { ch: '香', x: 0.7, p: 0.5 }], box, 19, 1, 0).l)).toBe(true);
    // two letters ("oo") are not dots
    const oo = drawLine([['low', 4], ['low', 3]]);
    expect(isDotLine(analyseLine(oo.c, chars(oo.c, oo.mid, [['o', 0], ['o', 1]]), BOX, 44, 1, 0).l)).toBe(false);
  });
});

describe('figurines: οπτικά hints ONNX (PUA encoding, OTHER rejection, consensus, fallback)', () => {
  // Probabilities [N, B, R, Q, K, OTHER]
  const pOf = (cls: number, conf = 0.96): Float32Array => {
    const a = new Float32Array(6).fill((1 - conf) / 5);
    a[cls] = conf;
    return a;
  };
  const withProbs = (cs: Cand[], probs: Float32Array): Cand[] => cs.map((c) => ({ ...c, probs }));

  it('PUA hint encoding/decoding: ανώνυμες ομάδες, ομάδες με hint (E0A0–E0EF) και μοναχικά (E0FA–E0FF)', () => {
    expect(figHint(figChar(0))).toBeNull();
    expect(figHint(figChar(0x9f))).toBeNull();
    expect(figHint(FIG_LONE)).toBeNull();
    const pieces = ['N', 'B', 'R', 'Q', 'K'] as const;
    pieces.forEach((p, idx) => {
      // 16 distinct cluster slots per piece in U+E0A0-U+E0EF
      expect(figHint(figChar(FIG_HINT_BASE + idx * FIG_HINT_SLOTS))).toBe(p);
      expect(figHint(figChar(FIG_HINT_BASE + idx * FIG_HINT_SLOTS + 15))).toBe(p);
      // lone figurine with hint in U+E0FA-U+E0FE
      expect(figHint(figChar(FIG_LONE_HINT_BASE + idx))).toBe(p);
    });
  });

  it('OTHER rejection: απορρίπτει σπόρους, ομάδες και μοναχικά με υψηλό P(OTHER), χωρίς να σπάει αλγεβρικά [KQRBN]', () => {
    const cands: Cand[] = [
      // unread candidates rejected by the classifier as OTHER (e.g. noise/letter)
      ...withProbs(moveLine('wide', ['x', 0.4], 1, 0).cands, pOf(5, 0.92)),
      ...withProbs(moveLine('wide', ['x', 0.5], 1, 1).cands, pOf(5, 0.91)),
      // lone candidate with P(OTHER) = 0.82 -> rejected
      ...withProbs(moveLine('bishop', null, 1, 2).cands, pOf(5, 0.82)),
      // letter "N" in an algebraic book (confidently read as "N"): always rejected
      ...withProbs(moveLine('knight', ['N', 0.5], 2, 0).cands, pOf(0, 0.95)),
      ...withProbs(moveLine('knight', ['N', 0.6], 2, 1).cands, pOf(0, 0.95)),
      ...[2, 3, 4, 5].flatMap((ln) => withProbs(moveLine('knight', ['N', 0.99], 2, ln).cands, pOf(0, 0.95))),
    ];
    const { cluster, clusters } = decideFigurines(cands);
    expect(clusters).toBe(0);
    expect(Array.from(cluster)).toEqual(Array(cands.length).fill(-1));
  });

  it('cluster consensus + διάσωση σπόρων Snip + hinted singleton', () => {
    const cands: Cand[] = [
      // 2 Knights confidently read by OCR as "2" (p=0.96): rescued by the CNN and turned into hinted cluster N
      ...withProbs(moveLine('knight', ['2', 0.96], 1, 0).cands, pOf(0, 0.96)),
      ...withProbs(moveLine('knight', ['2', 0.95], 1, 1).cands, pOf(0, 0.94)),
      // 1 lone Bishop (LONE) -> hinted singleton B (U+E0FB)
      ...withProbs(moveLine('bishop', null, 1, 2).cands, pOf(1, 0.92)),
      // 2 low-confidence ones (0.40/0.35/0.25) -> fall back to anonymous cluster U+E000
      ...withProbs(moveLine('wide', null, 2, 0).cands, new Float32Array([0.4, 0.35, 0.05, 0.05, 0.05, 0.1])),
      ...withProbs(moveLine('wide', null, 2, 1).cands, new Float32Array([0.38, 0.37, 0.05, 0.05, 0.05, 0.1])),
    ];
    const { cluster, clusters } = decideFigurines(cands);
    expect(clusters).toBe(2);
    // N cluster at E0A0..E0AF
    expect(cluster[0]).toBe(FIG_HINT_BASE);
    expect(cluster[1]).toBe(FIG_HINT_BASE);
    expect(figHint(figChar(cluster[0]))).toBe('N');
    // lone B at E0FB
    expect(cluster[2]).toBe(FIG_LONE_HINT_BASE + 1);
    expect(figHint(figChar(cluster[2]))).toBe('B');
    // anonymous cluster at E000
    expect(cluster[3]).toBe(0);
    expect(cluster[4]).toBe(0);
    expect(figHint(figChar(cluster[3]))).toBeNull();
  });

  it('bookparse: οπτικό hint λύνει ισοπαλία Qc7 έναντι Rc7, αποδίδει σχόλια χωρίς «?» και προαγωγές, ενώ η νομιμότητα υπερισχύει', () => {
    const para = (text: string, main = true): BookParagraph => ({
      page: 1,
      indent: 0,
      heading: false,
      caption: false,
      runs: [{ text, main }],
      text,
    });
    const diag = (placement: string, turn: 'w' | 'b'): BookParagraph => ({
      page: 1,
      indent: 0,
      heading: false,
      caption: false,
      runs: [],
      text: '',
      diagram: { placement, turn, label: null, caption: '' },
    });
    const qHint = figChar(FIG_LONE_HINT_BASE + 3); // U+E0FD = hinted singleton Q
    const rHint = figChar(FIG_LONE_HINT_BASE + 2); // U+E0FC = hinted singleton R
    const bHint = figChar(FIG_LONE_HINT_BASE + 1); // U+E0FB = hinted singleton B
    const kHint = figChar(FIG_LONE_HINT_BASE + 4); // U+E0FE = hinted singleton K

    // 1) Position where both Qc7 and Rc7 are legal (Black plays 18...Qc7 19.Rfc1 Rc8 20.Bxh7+ Kh8)
    // Black: Kg8, Qd8, Ra7, Rf8 (both Qd8 and Ra7 can reach c7!). White: Kg1, Bd3, Rf1, Ra1.
    const posQc7 = '3q1rk1/r4ppp/8/8/8/3B4/5PPP/R4RK1';
    const res1 = parseBook(
      [
        diag(posQc7, 'b'),
        para(`18...${qHint}c7 19.${rHint}fc1 ${rHint}c8 20.${bHint}xh7+ ${kHint}h8`),
        para(`Note: after 19.${bHint}a6 black has ${qHint}b6.`, false),
      ],
      { title: 't', author: '' },
    );
    const body1 = res1.pgn.split('\n\n')[1] ?? '';
    expect(body1).toContain('18... Qc7');
    expect(body1).not.toContain('Rc7');
    expect(body1).not.toContain('?');
    expect(body1).toContain('Ba6');
    expect(body1).toContain('Qb6');

    // 2) Legality override on a wrong visual hint: position allows both Qc7 and Rc7, but the hint says R,
    //    while the continuation 19.Ra2 Qxc2 (only if Qc7 was played!) or 19.Rfc1 Qa5 (4 moves) proves Q.
    //    Here we assign a wrong cluster hint (R) to an entire cluster that legality (unambiguous vote) learns as Q!
    const badCluster = figChar(FIG_HINT_BASE + 2 * FIG_HINT_SLOTS); // U+E0C0 (hint=R)
    const res2 = parseBook(
      [
        diag(posQc7, 'b'),
        // 18...Qh4 only the queen can reach h4 (the a7/f8 rook cannot!) -> learnGlyphs learns U+E0C0 = Q!
        para(`18...${badCluster}h4 19.Rfc1 ${badCluster}d4 20.Rd1 ${badCluster}c5 21.Rac1 ${badCluster}e7`),
        // 2nd position with Qc7/Rc7 ambiguity: the learned (Q) overrides the wrong visual hint (R)!
        diag(posQc7, 'b'),
        para(`18...${badCluster}c7`),
      ],
      { title: 't2', author: '' },
    );
    expect(res2.pgn).toContain('18... Qh4 19. Rfc1 Qd4 20. Rd1 Qc5 21. Rac1 Qe7');
    expect(res2.pgn).toContain('18... Qc7');
    expect(res2.pgn).not.toContain('Rc7');

    // 3) Promotion e8=<hint N> uses the visual hint (not default Q)
    const nHint = figChar(FIG_LONE_HINT_BASE + 0); // U+E0FA = hinted singleton N
    const res3 = parseBook(
      [diag('7k/4P3/8/8/8/8/8/4K3', 'w'), para(`1.e8=${nHint}`)],
      { title: 't3', author: '' },
    );
    expect(res3.pgn).toContain('1. e8=N');

    // 4) Lone figurines with hint (U+E0FA-U+E0FE) do NOT share learnGlyphs votes across different positions:
    //    in the 1st game qHint (U+E0FD) is forced as R (only a rook can reach a5), yet in the 2nd where both Q and R reach c7,
    //    it stays visual hint Q (Qc7) without being polluted by the R vote from the 1st game!
    const res4 = parseBook(
      [
        diag('6k1/8/8/8/8/8/8/R5K1', 'w'),
        para(`1.${qHint}a5`),
        diag(posQc7, 'b'),
        para(`18...${qHint}c7`),
      ],
      { title: 't4', author: '' },
    );
    expect(res4.pgn).toContain('1. Ra5');
    expect(res4.pgn).toContain('18... Qc7');
  });

  it('resolveFigModel: προτεραιότητα KNIGHTBASE_FIG_MODEL (και off/0 fallback) -> ppocr.json -> προεπιλεγμένο figurines.onnx', () => {
    const prev = process.env.KNIGHTBASE_FIG_MODEL;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-fig-env-'));
    const custom = path.join(tmp, 'custom.onnx');
    const manifest = path.join(tmp, 'manifest.onnx');
    fs.writeFileSync(custom, 'dummy');
    fs.writeFileSync(manifest, 'dummy');
    try {
      process.env.KNIGHTBASE_FIG_MODEL = 'off';
      expect(resolveFigModel(tmp, 'manifest.onnx')).toBeUndefined();
      process.env.KNIGHTBASE_FIG_MODEL = '0';
      expect(resolveFigModel(tmp, 'manifest.onnx')).toBeUndefined();
      process.env.KNIGHTBASE_FIG_MODEL = path.join(tmp, 'missing.onnx');
      expect(resolveFigModel(tmp, 'manifest.onnx')).toBeUndefined();
      process.env.KNIGHTBASE_FIG_MODEL = custom;
      expect(resolveFigModel(tmp, 'manifest.onnx')).toBe(custom);
      delete process.env.KNIGHTBASE_FIG_MODEL;
      expect(resolveFigModel(tmp, 'manifest.onnx')).toBe(manifest);
      const def = resolveFigModel(tmp);
      expect(def && def.endsWith('figurines.onnx')).toBe(true);
    } finally {
      if (prev === undefined) delete process.env.KNIGHTBASE_FIG_MODEL;
      else process.env.KNIGHTBASE_FIG_MODEL = prev;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
