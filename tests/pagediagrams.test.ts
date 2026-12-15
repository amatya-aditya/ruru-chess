// Page diagrams from a page image (PDF view next to the board): detection, cropped region, keeping the
// diagram package warm between pages, and POST /api/book/page-diagrams. The real package is not
// needed: a mock `recognize.js` responds with a fixed position and its process ID.
import fs from 'node:fs';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerBooks } from '../src/server/books/import.ts';
import { closeWarm, pageDiagrams, warmReader } from '../src/server/books/pagediagrams.ts';
import { cropGray } from '../src/server/books/pdf.ts';
import { findBoards, resize, type Gray } from '../src/server/books/vision.ts';
import { grayPng } from '../src/server/books/vlm.ts';
import { Router } from '../src/server/http.ts';
import type { Library } from '../src/server/library.ts';

/** Synthetic page: framed board, hatched dark squares, and "pieces" (filled or hollow circles). */
function page(pieces: Record<string, 'b' | 'w'>, x0 = 100, y0 = 150, side = 400): Gray {
  const w = 700;
  const h = 800;
  const px = new Uint8Array(w * h).fill(255);
  const cell = side / 8;
  const set = (x: number, y: number, v: number) => {
    if (x >= 0 && y >= 0 && x < w && y < h) px[y * w + x] = v;
  };
  for (let y = y0 - 4; y < y0 + side + 4; y++)
    for (let x = x0 - 4; x < x0 + side + 4; x++) {
      const inside = x >= x0 && x < x0 + side && y >= y0 && y < y0 + side;
      if (!inside) {
        if (x < x0 - 1 || x > x0 + side || y < y0 - 1 || y > y0 + side) set(x, y, 0);
        continue;
      }
      const c = Math.floor((x - x0) / cell);
      const r = Math.floor((y - y0) / cell);
      if ((r + c) % 2 === 1 && (x + y) % 6 < 2) set(x, y, 0);
    }
  for (const [sq, color] of Object.entries(pieces)) {
    const c = sq.charCodeAt(0) - 97;
    const r = 8 - Number(sq[1]);
    const cx = x0 + (c + 0.5) * cell;
    const cy = y0 + (r + 0.5) * cell;
    for (let y = Math.floor(cy - cell / 2); y < cy + cell / 2; y++)
      for (let x = Math.floor(cx - cell / 2); x < cx + cell / 2; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < cell * 0.4) set(x, y, 255);
        if (color === 'b' ? d < cell * 0.3 : Math.abs(d - cell * 0.28) < 2) set(x, y, 0);
      }
  }
  return { w, h, px };
}

/**
 * Font-rendered diagram: very light gray dark squares (236), 1-pixel border with inner white padding
 * (1 pixel left-right, 10 top-bottom) and 3-pixel gap between rows; full board. 50 × 50 squares starting at (120, 160).
 */
function lightPage(): Gray {
  const w = 700;
  const h = 800;
  const px = new Uint8Array(w * h).fill(255);
  const [x0, y0, cell, pitch] = [120, 160, 50, 53];
  const [fx0, fy0, fx1, fy1] = [x0 - 1, y0 - 10, x0 + 8 * cell + 1, y0 + 8 * pitch - 3 + 10];
  for (let x = fx0; x <= fx1; x++) px[fy0 * w + x] = px[fy1 * w + x] = 90;
  for (let y = fy0; y <= fy1; y++) px[y * w + fx0] = px[y * w + fx1] = 90;
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 8; c++)
      for (let y = y0 + r * pitch; y < y0 + r * pitch + cell; y++) for (let x = x0 + c * cell; x < x0 + (c + 1) * cell; x++) if ((r + c) % 2) px[y * w + x] = 236;
  const pieces: Array<[string, 'b' | 'w']> = [...'abcdefgh'].flatMap((f): Array<[string, 'b' | 'w']> => [[`${f}2`, 'w'], [`${f}7`, 'b']]);
  for (const s of ['a1', 'c1', 'd1', 'e1', 'g1', 'c3', 'f3']) pieces.push([s, 'w']);
  for (const s of ['a8', 'c8', 'd8', 'f8', 'g8', 'c6', 'f6']) pieces.push([s, 'b']);
  for (const [sq, color] of pieces) {
    const cx = x0 + (sq.charCodeAt(0) - 97 + 0.5) * cell;
    const cy = y0 + (8 - Number(sq[1])) * pitch + cell / 2;
    for (let y = Math.floor(cy - cell / 2); y < cy + cell / 2; y++)
      for (let x = Math.floor(cx - cell / 2); x < cx + cell / 2; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < cell * 0.4) px[y * w + x] = 255;
        if (color === 'b' ? d < cell * 0.3 : Math.abs(d - cell * 0.28) < 2) px[y * w + x] = 0;
      }
  }
  return { w, h, px };
}

const img = page({ e1: 'w', e8: 'b', d4: 'w', c5: 'b', h7: 'b', a2: 'w' });
const near = (a: number, b: number, tol: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

// mock package: fixed position, with the process ID in confidence (to show whether it gets reused)
const cdn = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-cdn-page-'));
fs.mkdirSync(path.join(cdn, 'diagram'));
fs.writeFileSync(path.join(cdn, 'diagram', 'recognize.js'), `export function recognize() { return { ok: true, placement: '4k3/8/8/8/8/8/8/R3K2R', confidence: process.pid }; }`);
// and one that cannot find the board on its own: only with our grid (400-pixel board, snip with 40-pixel margin)
const gridOnly = path.join(cdn, 'grid-only');
fs.mkdirSync(path.join(gridOnly, 'diagram'), { recursive: true });
fs.writeFileSync(
  path.join(gridOnly, 'diagram', 'recognize.js'),
  `export function recognize(img, opts) {
    const g = opts?.grid;
    const near = (a, b) => Math.abs(a - b) < 12;
    return g && near(g.xs[0], 40) && near(g.ys[0], 40) && near(g.xs[8] - g.xs[0], 400) && near(g.ys[8] - g.ys[0], 400) ? { ok: true, placement: '4k3/8/8/8/8/8/8/R3K2R', confidence: 1 } : { ok: false, error: 'no-board' };
  }`,
);
// mock package where auto-grid misses pieces in `img` (e1, e8, d4, c5, h7, a2), while the supplied grid finds all of them
const gridBetter = path.join(cdn, 'grid-better');
fs.mkdirSync(path.join(gridBetter, 'diagram'), { recursive: true });
fs.writeFileSync(
  path.join(gridBetter, 'diagram', 'recognize.js'),
  `let calls = 0;
  export function recognize(img, opts) {
    calls++;
    if (opts?.grid) return { ok: true, placement: '4k3/7p/8/2p5/3P4/8/P7/4K3', confidence: 0.64 };
    return { ok: true, placement: '4k3/8/8/8/8/8/8/4K3', confidence: 0.65 + calls * 0 };
  }`,
);
// mock package where auto finds all pieces and the supplied grid misses them
const autoBetter = path.join(cdn, 'auto-better');
fs.mkdirSync(path.join(autoBetter, 'diagram'), { recursive: true });
fs.writeFileSync(
  path.join(autoBetter, 'diagram', 'recognize.js'),
  `export function recognize(img, opts) {
    if (opts?.grid) return { ok: true, placement: '4k3/8/8/8/8/8/8/4K3', confidence: 0.9 };
    return { ok: true, placement: '4k3/7p/8/2p5/3P4/8/P7/4K3', confidence: 0.61 };
  }`,
);
const was = process.env.KNIGHTBASE_CDN_DIR;
// no package, except where the test specifies one (not the system-installed one)
process.env.KNIGHTBASE_CDN_DIR = path.join(cdn, 'missing');

afterAll(() => {
  closeWarm();
  if (was === undefined) delete process.env.KNIGHTBASE_CDN_DIR;
  else process.env.KNIGHTBASE_CDN_DIR = was;
  fs.rmSync(cdn, { recursive: true, force: true });
});

describe('διαγράμματα σελίδας (χωρίς το πακέτο)', () => {
  it('βρίσκει τη σκακιέρα της σελίδας, στις συντεταγμένες της εικόνας που στάλθηκε', async () => {
    const [d, ...rest] = await pageDiagrams(img);
    expect(rest).toEqual([]);
    expect(d.source).toBe('shapes');
    near(d.box.x, 100, 8);
    near(d.box.y, 150, 8);
    near(d.box.w, 400, 12);
    near(d.box.h, 400, 12);
    expect(d.fen.startsWith(`${d.placement} w `)).toBe(true);
  });

  it('πολύ ανοιχτά γκρι τετράγωνα με λεπτό πλαίσιο που απέχει: το findBoards δεν τη δέχεται, η δεύτερη ευθυγράμμιση ναι', async () => {
    const light = lightPage();
    expect(findBoards(light, 64)).toEqual([]);
    const [d, ...rest] = await pageDiagrams(light);
    expect(rest).toEqual([]);
    near(d.box.x, 120, 6);
    near(d.box.y, 160, 6);
    near(d.box.w, 400, 12);
    near(d.box.h, 421, 12);
  });

  it('σελίδα χωρίς σκακιέρα: τίποτα', async () => {
    expect(await pageDiagrams({ w: 600, h: 800, px: new Uint8Array(600 * 800).fill(255) })).toEqual([]);
  });

  it('κομμένη περιοχή σε μικρή εικόνα: μεγεθύνεται για την αναγνώριση, οι συντεταγμένες μένουν της περιοχής', async () => {
    // (the region around the board, at half size: 240 × 240 pixels)
    const crop = cropGray(img, 80, 130, 520, 570);
    const small = resize(crop, 220, 220);
    const [d, ...rest] = await pageDiagrams(small, { single: true });
    expect(rest).toEqual([]);
    near(d.box.x, 10, 6);
    near(d.box.y, 10, 6);
    near(d.box.w, 200, 10);
  });

  it('κομμένη περιοχή χωρίς σκακιέρα που αναγνωρίζεται: ένα διάγραμμα, όλη η περιοχή', async () => {
    const [d, ...rest] = await pageDiagrams({ w: 200, h: 200, px: new Uint8Array(200 * 200).fill(255) }, { single: true });
    expect(rest).toEqual([]);
    expect(d.box).toEqual({ x: 0, y: 0, w: 200, h: 200 });
    expect(d.valid).toBe(false);
  });
});

describe('διαγράμματα σελίδας με το πακέτο', () => {
  beforeAll(() => {
    process.env.KNIGHTBASE_CDN_DIR = cdn;
  });
  afterAll(() => {
    closeWarm();
    process.env.KNIGHTBASE_CDN_DIR = path.join(cdn, 'missing');
  });

  it('η θέση του πακέτου, με ροκέ όταν βασιλιάς και πύργοι είναι στη θέση τους', async () => {
    const [d] = await pageDiagrams(img, { read: warmReader() });
    expect(d.source).toBe('net');
    expect(d.placement).toBe('4k3/8/8/8/8/8/8/R3K2R');
    expect(d.fen).toBe('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1');
    expect(d.valid).toBe(true);
  }, 30000);

  it('οι ίδιες διεργασίες από σελίδα σε σελίδα· νέες μόνο αφού κλείσουν', async () => {
    const crop = cropGray(img, 60, 110, 540, 590);
    const first = (await warmReader()!([crop]))[0]?.confidence;
    const again = (await warmReader()!([crop]))[0]?.confidence;
    expect(first).toBeGreaterThan(0);
    expect(again).toBe(first);
    closeWarm();
    const fresh = (await warmReader()!([crop]))[0]?.confidence;
    expect(fresh).toBeGreaterThan(0);
    expect(fresh).not.toBe(first);
  }, 30000);

  it('το πακέτο δεν βρίσκει μόνο του τη σκακιέρα: δεύτερη προσπάθεια με τις γραμμές του πλέγματος που βρήκαμε', async () => {
    process.env.KNIGHTBASE_CDN_DIR = gridOnly;
    try {
      const [d] = await pageDiagrams(img, { read: warmReader() });
      expect(d.source).toBe('net');
      expect(d.placement).toBe('4k3/8/8/8/8/8/8/R3K2R');
    } finally {
      closeWarm();
      process.env.KNIGHTBASE_CDN_DIR = cdn;
    }
  }, 30000);

  it('με πληρότητα τετραγώνων (occ): προτιμά το δοσμένο πλέγμα όταν το αυτόματο χάνει κομμάτια, και το αντίστροφο', async () => {
    process.env.KNIGHTBASE_CDN_DIR = gridBetter;
    try {
      const [d] = await pageDiagrams(img, { read: warmReader() });
      expect(d.source).toBe('net');
      expect(d.placement).toBe('4k3/7p/8/2p5/3P4/8/P7/4K3');
      // without `occ`, no 2nd pass with `grid` runs when auto succeeds
      const crop = cropGray(img, 60, 110, 540, 590);
      const line = (from: number, len: number) => Array.from({ length: 9 }, (_, i) => from + (i * len) / 8);
      const noOcc = await warmReader()!([{ ...crop, grid: { xs: line(40, 400), ys: line(40, 400) } }]);
      expect(noOcc[0]?.placement).toBe('4k3/8/8/8/8/8/8/4K3');
    } finally {
      closeWarm();
    }
    process.env.KNIGHTBASE_CDN_DIR = autoBetter;
    try {
      const [d] = await pageDiagrams(img, { read: warmReader() });
      expect(d.source).toBe('net');
      expect(d.placement).toBe('4k3/7p/8/2p5/3P4/8/P7/4K3');
    } finally {
      closeWarm();
      process.env.KNIGHTBASE_CDN_DIR = cdn;
    }
  }, 30000);

  it('χωρίς εγκατεστημένο πακέτο: κανένας αναγνώστης', () => {
    process.env.KNIGHTBASE_CDN_DIR = path.join(cdn, 'missing');
    expect(warmReader()).toBeNull();
    process.env.KNIGHTBASE_CDN_DIR = cdn;
  });
});

describe('POST /api/book/page-diagrams', () => {
  let server: http.Server;
  let base: string;
  beforeAll(async () => {
    const router = new Router();
    registerBooks(router, {} as Library);
    server = await router.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  const post = (body: Uint8Array | string, type = 'image/png', q = '') => fetch(`${base}/api/book/page-diagrams${q}`, { method: 'POST', headers: { 'Content-Type': type }, body: typeof body === 'string' ? body : new Uint8Array(body) });

  it('PNG της σελίδας: τα διαγράμματα με το μέγεθος της εικόνας', async () => {
    const r = await post(grayPng(img));
    expect(r.status).toBe(200);
    const out = (await r.json()) as { w: number; h: number; diagrams: Array<{ box: { x: number }; source: string }> };
    expect([out.w, out.h]).toEqual([700, 800]);
    expect(out.diagrams).toHaveLength(1);
    near(out.diagrams[0].box.x, 100, 8);
    expect(out.diagrams[0].source).toBe('shapes');
  });

  it('?single=1: πάντα ένα διάγραμμα', async () => {
    const r = await post(grayPng({ w: 120, h: 120, px: new Uint8Array(120 * 120).fill(255) }), 'image/png', '?single=1');
    expect(((await r.json()) as { diagrams: unknown[] }).diagrams).toHaveLength(1);
  });

  it('άλλος τύπος ή χαλασμένη εικόνα: καθαρό μήνυμα', async () => {
    const wrongType = await post('x', 'text/plain');
    expect(wrongType.status).toBe(415);
    const broken = await post(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
    expect(broken.status).toBe(400);
    expect(((await broken.json()) as { error: string }).error).toMatch(/δεν διαβάζεται/);
  });
});
