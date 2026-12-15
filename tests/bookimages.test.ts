import { describe, expect, it } from 'vitest';
import { boardCells, findBoards, readBmp, turnMark, writeBmp, type Cell, type Gray } from '../src/server/books/vision.ts';
import { fillPolygons, pathPolygons, pieceTemplates, placements, readBoards, refine } from '../src/server/books/pieces.ts';
import { annotateDiagrams, turnOf, type Item } from '../src/server/books/diagrams.ts';
import { dropStrayLabels, pageLines, textQuality } from '../src/server/books/pdf.ts';
import { movesFit, placementDiff, type DiagramEvidence } from '../src/core/bookparse.ts';

// Synthetic page: framed board, hatched dark squares, and "pieces" (filled or hollow circles);
// `high`: board height, if not square
function page(pieces: Record<string, 'b' | 'w'>, x0 = 100, y0 = 150, side = 400, w = 700, h = 800, high = side): Gray {
  const px = new Uint8Array(w * h).fill(255);
  const cell = side / 8;
  const rowH = high / 8;
  const set = (x: number, y: number, v: number) => {
    if (x >= 0 && y >= 0 && x < w && y < h) px[y * w + x] = v;
  };
  for (let y = y0 - 4; y < y0 + high + 4; y++)
    for (let x = x0 - 4; x < x0 + side + 4; x++) {
      const inside = x >= x0 && x < x0 + side && y >= y0 && y < y0 + high;
      if (!inside) {
        if (x < x0 - 1 || x > x0 + side || y < y0 - 1 || y > y0 + high) set(x, y, 0);
        continue;
      }
      const c = Math.floor((x - x0) / cell);
      const r = Math.floor((y - y0) / rowH);
      if ((r + c) % 2 === 1 && (x + y) % 6 < 2) set(x, y, 0);
    }
  for (const [sq, color] of Object.entries(pieces)) {
    const c = sq.charCodeAt(0) - 97;
    const r = 8 - Number(sq[1]);
    const cx = x0 + (c + 0.5) * cell;
    const cy = y0 + (r + 0.5) * rowH;
    for (let y = Math.floor(cy - rowH / 2); y < cy + rowH / 2; y++)
      for (let x = Math.floor(cx - cell / 2); x < cx + cell / 2; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < cell * 0.4) set(x, y, 255); // white halo (clears the hatching)
        if (color === 'b' ? d < cell * 0.3 : Math.abs(d - cell * 0.28) < 2) set(x, y, 0);
      }
  }
  return { w, h, px };
}

describe('διαγράμματα-εικόνες: εντοπισμός σκακιέρας', () => {
  const pieces = { e1: 'w', e8: 'b', d4: 'w', c5: 'b', h7: 'b', a2: 'w' } as const;
  const img = page(pieces);

  it('βρίσκει τη σκακιέρα μέσα στο πλαίσιο', () => {
    const boards = findBoards(img);
    expect(boards).toHaveLength(1);
    // (up to 0.15 of a square: squares are read with padding, and pieces are centered)
    expect(Math.abs(boards[0].x - 100)).toBeLessThanOrEqual(8);
    expect(Math.abs(boards[0].y - 150)).toBeLessThanOrEqual(8);
    expect(Math.abs(boards[0].side - 400)).toBeLessThanOrEqual(12);
  });

  it('βρίσκει σκακιέρα με κολλημένο πλαϊνό σήμα (ασύμμετρο περίγραμμα w > h)', () => {
    const withBadge: Gray = { w: img.w, h: img.h, px: new Uint8Array(img.px) };
    // dark side marker (44 × 80 px) attached right next to the board frame (x = 502..546)
    for (let y = 160; y < 240; y++) for (let x = 502; x < 546; x++) withBadge.px[y * withBadge.w + x] = 0;
    const boards = findBoards(withBadge);
    expect(boards).toHaveLength(1);
    expect(Math.abs(boards[0].x - 100)).toBeLessThanOrEqual(8);
    expect(Math.abs(boards[0].y - 150)).toBeLessThanOrEqual(8);
    expect(Math.abs(boards[0].side - 400)).toBeLessThanOrEqual(12);
  });

  it('βρίσκει σκακιέρα με συντεταγμένες κολλημένες στο πλαίσιο (λεπτό λευκό διάκενο αριστερά και κάτω)', () => {
    // page as rendered by scan reading (8-pixel blocks): the 8 white pixels between the frame and the
    // ranks 1-8 and files a-h do not separate them from the board, and the region starts nearly half a square outside
    // the frame. Board also slightly wide (800 × 784, 800 × 776), as often seen on a rendered page.
    const full: Record<string, 'b' | 'w'> = {};
    for (const sq of 'b8 c8 d8 e8 g8 b7 f7 g7 e6 g6 a5 c5 e5 h5'.split(' ')) full[sq] = 'b';
    for (const sq of 'b6 b5 a4 c4 e4 g4 e3 f3 h3 c2 g2 d1 f1 g1'.split(' ')) full[sq] = 'w';
    const x0 = 400;
    const y0 = 300;
    const side = 800;
    for (const high of [784, 776]) {
      const labelled = page(full, x0, y0, side, 1800, 2000, high);
      const outline = (xa: number, ya: number, xb: number, yb: number) => {
        for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) if (x < xa + 4 || x >= xb - 4 || y < ya + 4 || y >= yb - 4) labelled.px[y * labelled.w + x] = 0;
      };
      for (let i = 0; i < 8; i++) {
        const cy = Math.round(y0 + (i + 0.5) * (high / 8));
        outline(x0 - 38, cy - 20, x0 - 12, cy + 20);
        const cx = Math.round(x0 + (i + 0.5) * (side / 8));
        outline(cx - 11, y0 + high + 12, cx + 11, y0 + high + 36);
      }
      const boards = findBoards(labelled);
      expect(boards).toHaveLength(1);
      expect(Math.abs(boards[0].x - x0)).toBeLessThanOrEqual(15);
      expect(Math.abs(boards[0].y - y0)).toBeLessThanOrEqual(15);
      const occ = boardCells(labelled, boards[0]).flatMap((c, i) => (c.occ ? [`${'abcdefgh'[i % 8]}${8 - (i >> 3)}`] : []));
      expect(occ.sort()).toEqual(Object.keys(full).sort());
    }
  });

  it('κατειλημμένα τετράγωνα: μόνο όπου υπάρχει κομμάτι, σε ανοιχτά και γραμμοσκιασμένα', () => {
    const cells = boardCells(img, findBoards(img)[0]);
    const occ = cells.flatMap((c, i) => (c.occ ? [`${'abcdefgh'[i % 8]}${8 - (i >> 3)}`] : []));
    expect(occ.sort()).toEqual(Object.keys(pieces).sort());
  });

  it('σελίδα χωρίς σκακιέρα (κείμενο, πλαίσια): τίποτα', () => {
    const w = 400;
    const h = 300;
    const px = new Uint8Array(w * h).fill(255);
    for (let y = 20; y < 280; y += 12) for (let x = 20; x < 380; x++) if ((x >> 3) % 5 !== 4) px[y * w + x] = 0;
    expect(findBoards({ w, h, px })).toEqual([]);
  });

  it('BMP 8 bit: γράψιμο και διάβασμα', () => {
    const g: Gray = { w: 5, h: 3, px: Uint8Array.from([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 255]) };
    expect(readBmp(writeBmp(g))).toEqual(g);
  });
});

describe('διαγράμματα-εικόνες: κομμάτια', () => {
  it('SVG path σε μάσκα (γραμμές, καμπύλες, τόξα)', () => {
    const area = (d: string) => fillPolygons(pathPolygons(d), 20, 2).reduce((n, v) => n + v, 0);
    expect(area('M0 0H10V10H0Z')).toBe(400);
    expect(area('M0 0h5v10H0z')).toBe(200);
    // radius-5 circle with two arcs: ≈ π·10² pixels
    expect(Math.abs(area('M0 5a5 5 0 1 0 10 0a5 5 0 1 0-10 0z') - Math.PI * 100)).toBeLessThan(25);
  });

  it('σιλουέτες των κομματιών Merida της εφαρμογής', () => {
    const t = pieceTemplates();
    expect(t.map((x) => x.type)).toEqual(['K', 'Q', 'R', 'B', 'N', 'P']);
    for (const x of t) expect(x.shape.h).toBeGreaterThan(0.6);
  });

  // Synthetic squares: each piece (per square color) has its own pattern, with a little noise
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const patterns = new Map<string, Float32Array>();
  const pattern = (p: string, dark: boolean) => {
    const key = p + dark;
    if (!patterns.has(key)) {
      // black: filled (heavy ink); white: outline, and on dark squares a white halo (negative values)
      const a = new Float32Array(256);
      const black = p === p.toLowerCase();
      for (let k = 0; k < 256; k++) a[k] = rnd() < (black ? 0.5 : 0.3) ? (black ? 0.65 : 0.35) : dark && !black && rnd() < 0.5 ? -0.3 : 0;
      patterns.set(key, a);
    }
    return patterns.get(key)!;
  };
  const cellsOf = (placement: string): Cell[] => {
    const rows = placement.split('/').map((r) => r.replace(/\d/g, (d) => '.'.repeat(Number(d))));
    return Array.from({ length: 64 }, (_, i) => {
      const dark = ((i >> 3) + (i & 7)) % 2 === 1;
      const p = rows[i >> 3][i & 7];
      const base = p === '.' ? new Float32Array(256) : pattern(p, dark);
      const sharp = base.map((v) => v + (rnd() - 0.5) * 0.06);
      return { dark, sharp, contrast: 0.3, bg: dark ? 0.3 : 0, occ: p !== '.' };
    });
  };
  const truth = [
    'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R',
    'rnbqkb1r/pppp1ppp/5n2/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR',
    'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R',
    'rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R',
    'r2qkb1r/ppp2ppp/2np1n2/4p2b/2B1P3/2NP1N1P/PPP2PP1/R1BQK2R',
  ];

  it('γνωστές θέσεις από το κείμενο διορθώνουν τα ονόματα των ομάδων', () => {
    const r = readBoards(truth.map(cellsOf));
    const ev = new Map<number, DiagramEvidence>(truth.map((t, i) => [i, { positions: [t] }]));
    refine(r, ev, movesFit);
    expect(placements(r)).toEqual(truth);
  });

  it('η θέση ενός διαγράμματος επιβεβαιώνεται από τις κινήσεις που ακολουθούν', () => {
    expect(movesFit(truth[0], null, [{ san: 'Bb5', num: 3, black: false }, { san: 'a6', num: 3, black: true }])).toBe(2);
    expect(movesFit(truth[0], null, [{ san: 'Bc5', num: 3, black: false }])).toBe(0);
    // stops at variation (non-continuing move number)
    expect(movesFit(truth[0], null, [{ san: 'Bb5', num: 3, black: false }, { san: 'Bc4', num: 3, black: false }])).toBe(1);
    expect(placementDiff(truth[0], truth[3])).toBe(6);
  });
});

describe('διαγράμματα-εικόνες: αριθμός, λεζάντα, σειρά', () => {
  const board = (x: number, y: number): Item => ({ str: '\u0001', x, y, w: 160, size: 20, font: '#diagram', diagram: { placement: '8/8/8/8/8/8/8/8', turn: null, label: null, caption: '', x, y, id: 0 } });
  const text = (t: string, x: number, y: number): Item => ({ str: t, x, y, w: t.length * 5, size: 10, font: 'ocr' });

  it('«19. White to move» κάτω από τη σκακιέρα', () => {
    const d = board(100, 500);
    const rest = annotateDiagrams([d], [text('19.', 120, 320), text('White', 140, 320), text('to', 170, 320), text('move', 185, 320), text('Other text', 100, 200)]);
    expect(d.diagram).toMatchObject({ label: '19', turn: 'w', caption: 'White to move' });
    expect(rest.map((t) => t.str)).toEqual(['Other text']);
  });

  it('κινήσεις κάτω από τη σκακιέρα δεν είναι αριθμός άσκησης', () => {
    const d = board(100, 500);
    annotateDiagrams([d], [text('8', 100, 320), text('...', 110, 320), text('Nxe5', 130, 320), text('14', 100, 560), text('Nc5', 115, 560)]);
    expect(d.diagram!.label).toBeNull();
  });

  it('σειρά από το τρίγωνο πάνω από τη δεξιά γωνία: △ ο Λευκός, ▼ ο Μαύρος, και τα δύο ή τίποτα: καμία', () => {
    // τρίγωνο πλάτους 28 και ύψους 25 με κέντρο το x και κορυφή (ή βάση) στο y = 80, πάνω από τη σκακιέρα (100, 150, 400)
    const tri = (img: Gray, x: number, up: boolean, filled: boolean) => {
      for (let r = 0; r < 25; r++) {
        const half = (14 * (up ? r : 24 - r)) / 24;
        for (let dx = -14; dx <= 14; dx++) {
          const edge = Math.abs(Math.abs(dx) - half) < 1.5 || (up ? r >= 23 : r <= 1);
          if (Math.abs(dx) <= half && (filled || edge)) img.px[(80 + r) * img.w + x + dx] = 0;
        }
      }
    };
    const mark = (draw: (img: Gray) => void) => {
      const img = page({ e1: 'w', e8: 'b' });
      draw(img);
      const [b] = findBoards(img);
      return turnMark(img, b);
    };
    expect(mark((img) => tri(img, 480, true, false))).toBe('w');
    expect(mark((img) => tri(img, 480, false, true))).toBe('b');
    expect(mark((img) => (tri(img, 450, true, false), tri(img, 485, false, true)))).toBeNull();
    expect(mark(() => {})).toBeNull();
    // ανοιχτό σύμβολο μέσα σε κείμενο (φιγούρα κολλημένη σε γράμματα): όχι σήμα
    expect(
      mark((img) => {
        tri(img, 480, true, false);
        for (let y = 82; y < 105; y++) for (let x = 498; x < 510; x++) img.px[y * img.w + x] = 0;
      }),
    ).toBeNull();
  });

  it('σειρά από λεζάντα παλιού βιβλίου', () => {
    expect(turnOf("Position after White's 26th move.")).toBe('b');
    expect(turnOf('Position after Black’s 14th move')).toBe('w');
    expect(turnOf('Black to play and win')).toBe('b');
    expect(turnOf('Παίζει ο Λευκός')).toBe('w');
  });
});

describe('σελίδες για OCR', () => {
  const it2 = (str: string): Item => ({ str, x: 0, y: 0, w: 10, size: 10, font: 'f' });

  it('ποιότητα κειμένου: κανονικό, «σκουπίδια» (χωρίς ToUnicode), σχεδόν τίποτα', () => {
    expect(textQuality(['The hanging pawns at c5 and d5 must be put under pressure.', '1.Ne1! Rbc8 2.Bg4'].map(it2))).toBe('good');
    expect(textQuality(['\u001f 9 \u001d J\u000fÇ Rv~±nÇ´ ¬ Ç«¬ÄnÇ ))\u0007ÇNX\\Ç´¬Ç¢¬ÄnÇ )\u0018\u0004Ç Rz´nÇ´¬Ç¢¬ÄnÇ'].map(it2))).toBe('garbage');
    expect(textQuality(['12'].map(it2))).toBe('none');
  });

  it('διπλή σελίδα με δύο στήλες η καθεμιά: τέσσερις στήλες με τη σειρά', () => {
    const items: Item[] = [];
    // four columns (x = 0, 220, 600, 820), 12 lines each
    ['A', 'B', 'C', 'D'].forEach((col, k) => {
      for (let i = 0; i < 12; i++) items.push({ str: `${col}${i} text text text`, x: [0, 220, 600, 820][k], y: 700 - i * 14, w: 170, size: 10, font: 'ocr' });
    });
    const order = pageLines(items, 1).map((l) => l.segs.map((s) => s.text).join(' ')[0]);
    expect(order.join('')).toBe('A'.repeat(12) + 'B'.repeat(12) + 'C'.repeat(12) + 'D'.repeat(12));
  });
});

describe('αριθμοί ασκήσεων στα διαγράμματα-εικόνες', () => {
  const d = (label: string | null) => ({ placement: '8/8/8/8/8/8/8/8', turn: null, label, caption: '', id: 0 });
  it('μένουν σε βιβλίο ασκήσεων (συνεχόμενοι, με όποια σειρά στη σελίδα)', () => {
    const ds = ['19', '22', '20', '23', '21', '24', '25'].map(d);
    dropStrayLabels(ds);
    expect(ds.map((x) => x.label)).toEqual(['19', '22', '20', '23', '21', '24', '25']);
  });
  it('φεύγουν σε βιβλίο παρτίδων (αριθμοί κινήσεων)', () => {
    const ds = ['26', '15', '31', '15', '9', '40'].map(d);
    dropStrayLabels(ds);
    expect(ds.every((x) => x.label === null)).toBe(true);
  });
});
