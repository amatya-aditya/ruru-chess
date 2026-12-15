/** Book to database: the PDF is uploaded from the window (POST /api/book/upload), parsed, and the temporary copy is deleted. */
import fs from 'node:fs';
import type http from 'node:http';
import { get as httpGet } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerBooks } from '../src/server/books/import.ts';
import { insideBox } from '../src/server/books/pdf.ts';
import { fromPosition } from '../src/server/books/snip.ts';
import { Router } from '../src/server/http.ts';
import type { Library } from '../src/server/library.ts';

/**
 * "Cancel" on "Import pages": with `hold.on`, reading waits until cancelled (a small PDF reads in
 * milliseconds) and `hold.entered` reports when it started. `hold.book`: this is "read" instead of the PDF.
 */
const hold = vi.hoisted(() => ({ on: false, entered: () => {}, book: null as ((opts: { pictures?: boolean }, file: string) => unknown) | null }));
vi.mock('../src/server/books/pdf.ts', async (importOriginal) => {
  const m = await importOriginal<typeof import('../src/server/books/pdf.ts')>();
  return {
    ...m,
    readPdfBook: async (file: string, opts: Parameters<typeof m.readPdfBook>[1] = {}) => {
      if (hold.on) {
        hold.entered();
        await new Promise((r) => opts.signal?.addEventListener('abort', r));
      }
      if (hold.book) return hold.book(opts, file) as Awaited<ReturnType<typeof m.readPdfBook>>;
      return m.readPdfBook(file, opts);
    },
  };
});

/**
 * Minimal single-page PDF (612 × 792 pt) with standard fonts: F1 Helvetica (body), F2 Helvetica-Bold (main
 * line). Each line at `x`, `y` (pt, with y pointing up as in PDF), otherwise stacked one below another.
 */
function makePdf(lines: Array<{ text: string; bold?: boolean; size?: number; x?: number; y?: number }>): Buffer {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const ops = lines.map((l, i) => `BT /${l.bold ? 'F2' : 'F1'} ${l.size ?? 10} Tf ${l.x ?? 72} ${l.y ?? 740 - i * 30} Td (${esc(l.text)}) Tj ET`).join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(ops, 'latin1')} >>\nstream\n${ops}\nendstream`,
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
  return Buffer.from(out, 'latin1');
}

const BOOK = makePdf([
  { text: 'Chapter 1 \x96 Open Games', size: 16 },
  { text: '1.e4 e5 2.Nf3 Nc6 3.Bb5', bold: true },
  { text: 'A) 3.Bc4 Bc5 4.c3 Nf6 This is the Italian. White will continue with 0-0 and d4.' },
  { text: 'B) 3.Nc3 Nf6 is the Four Knights, a quiet and solid choice for both sides.' },
  { text: '3...a6', bold: true },
]);

let server: http.Server;
let base: string;
const opened: string[] = [];
/** test jobs (their temporary folders are deleted at the end) */
const created: string[] = [];
const jobDir = (id: string) => path.join(os.tmpdir(), 'knightbase-book', id);

beforeAll(async () => {
  const lib = {
    openFile: (p: string) => {
      opened.push(fs.readFileSync(p, 'utf8'));
      fs.rmSync(p, { force: true });
      return { entry: { id: 'db1' }, job: undefined };
    },
  } as unknown as Library;
  const router = new Router();
  registerBooks(router, lib);
  server = await router.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
  for (const id of created) fs.rmSync(jobDir(id), { recursive: true, force: true });
});

const upload = (body: Buffer | string, type = 'application/pdf') =>
  fetch(`${base}/api/book/upload?name=${encodeURIComponent('Δοκιμή.pdf')}&shapes=0`, {
    method: 'POST',
    headers: { 'Content-Type': type },
    body: typeof body === 'string' ? body : new Uint8Array(body),
  });

/** Waits until the job finishes (or fails). */
async function finished(id: string): Promise<{ status: string; error?: string; title: string; file: string }> {
  for (let i = 0; i < 200; i++) {
    const { jobs } = (await (await fetch(`${base}/api/book/imports`)).json()) as { jobs: Array<{ id: string; status: string; error?: string; title: string; file: string }> };
    const j = jobs.find((x) => x.id === id);
    if (j && !['reading', 'parsing', 'importing'].includes(j.status)) return j;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('η εργασία δεν τελείωσε');
}

describe('Βιβλίο σε βάση: φόρτωση του PDF από το παράθυρο', () => {
  it('δέχεται μόνο application/pdf και μόνο αρχεία PDF', async () => {
    expect((await upload(BOOK, 'text/plain')).status).toBe(415);
    const r = await upload('δεν είναι PDF');
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: string }).error).toMatch(/δεν είναι PDF/);
  });

  it('το PDF γίνεται βάση και το προσωρινό αντίγραφο σβήνεται', async () => {
    const r = await upload(BOOK);
    expect(r.status).toBe(200);
    const { job } = (await r.json()) as { job: { id: string; file: string } };
    created.push(job.id);
    expect(job.file).toBe('Δοκιμή.pdf');
    const done = await finished(job.id);
    expect(done.status).toBe('done');
    expect(done.title).toBe('Δοκιμή');
    expect(opened).toHaveLength(1);
    const pgn = opened[0].replace(/\s+/g, ' ');
    expect(pgn).toContain('[White "1. Open Games"]');
    expect(pgn).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5 (3. Bc4 Bc5 4. c3 Nf6');
    expect(pgn).toContain('3... a6');
    expect(fs.existsSync(path.join(jobDir(job.id), 'book.pdf'))).toBe(false);
  });

  it('PDF χωρίς κείμενο (σκαναρισμένες σελίδες): το λέει καθαρά', async () => {
    const r = await upload(makePdf([]));
    const { job } = (await r.json()) as { job: { id: string } };
    created.push(job.id);
    const done = await finished(job.id);
    expect(done.status).toBe('error');
    expect(done.error).toMatch(/σκαναρισμένο βιβλίο/);
  });

  it('χαλασμένο PDF: μήνυμα για τον χρήστη, όχι σφάλμα του pdf.js', async () => {
    const r = await upload('%PDF-1.4\nσκουπίδια χωρίς αντικείμενα\n');
    const { job } = (await r.json()) as { job: { id: string } };
    created.push(job.id);
    const done = await finished(job.id);
    expect(done.status).toBe('error');
    expect(done.error).toMatch(/δεν είναι έγκυρο PDF/);
    expect(fs.existsSync(jobDir(job.id))).toBe(false);
  });
});

describe('Εισαγωγή σελίδων: συνεδρία PDF της προβολής (POST /api/book/pdf-session)', () => {
  const session = (body: Buffer | string, type = 'application/pdf') =>
    fetch(`${base}/api/book/pdf-session?name=${encodeURIComponent('Δοκιμή.pdf')}`, { method: 'POST', headers: { 'Content-Type': type }, body: typeof body === 'string' ? body : new Uint8Array(body) });
  const post = (sid: string, what: string, body?: unknown) =>
    fetch(`${base}/api/book/pdf-session/${sid}/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  const open = async () => {
    const r = await session(BOOK);
    expect(r.status).toBe(200);
    const { sid } = (await r.json()) as { sid: string };
    created.push(`pdf-${sid}`);
    return sid;
  };
  type Pages = { games: Array<{ title: string; white: string; black: string; moves: number; pgn: string; page?: number }>; pages?: number; cancelled?: boolean; verdict?: { level: string } };

  it('δέχεται μόνο PDF και κρατά ένα αντίγραφο ως το κλείσιμο', async () => {
    expect((await session(BOOK, 'text/plain')).status).toBe(415);
    const bad = await session('δεν είναι PDF');
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toMatch(/δεν είναι PDF/);
    const sid = await open();
    expect(fs.existsSync(path.join(jobDir(`pdf-${sid}`), 'book.pdf'))).toBe(true);
  });

  it('διαβάζει μόνο το εύρος σελίδων και δίνει τις παρτίδες για τη σκακιέρα', async () => {
    const sid = await open();
    const r = await post(sid, 'pages', { from: 1, to: 1 });
    expect(r.status).toBe(200);
    const res = (await r.json()) as Pages;
    expect(res.pages).toBe(1);
    expect(res.games.length).toBeGreaterThan(0);
    const g = res.games[0];
    expect(g.title).toBe('Δοκιμή');
    expect(g.white).toBe('1. Open Games');
    expect(g.moves).toBeGreaterThanOrEqual(3);
    expect(g.pgn.replace(/\s+/g, ' ')).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5');
    expect(res.verdict?.level).toBeTruthy();
    // pages past the end of the PDF: no game, not an error
    const none = (await (await post(sid, 'pages', { from: 2, to: 3 })).json()) as Pages;
    expect(none).toMatchObject({ games: [], pages: 0 });
    // the copy stays for the next range (not re-uploaded)
    expect(fs.existsSync(path.join(jobDir(`pdf-${sid}`), 'book.pdf'))).toBe(true);
  });

  it('«Μόνο κινήσεις»: χωρίς τα σχόλια, με τις βαριάντες', async () => {
    const sid = await open();
    const pgn = async (body: unknown) => ((await (await post(sid, 'pages', body)).json()) as Pages).games[0].pgn.replace(/\s+/g, ' ');
    const full = await pgn({ from: 1, to: 1 });
    const bare = await pgn({ from: 1, to: 1, movesOnly: true });
    expect(full).toContain('{');
    expect(bare).not.toContain('{');
    expect(bare).toContain('(');
    expect(bare).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5');
  });

  it('σελίδες ασκήσεων (μόνο διαγράμματα, 0 κινήσεις): οι θέσεις των διαγραμμάτων για τη σκακιέρα', async () => {
    const sid = await open();
    const para = (page: number, diagram?: { placement: string; turn: 'w' | 'b' | null; label: string | null; caption: string }) => ({
      page,
      indent: 0,
      heading: false,
      caption: false,
      runs: [],
      text: diagram ? '' : 'Exercises',
      diagram,
    });
    // (1st pass without `pictures: true` → 0 moves and 0 diagrams → 2nd pass with `pictures: true` → positions)
    const reads: boolean[] = [];
    hold.book = (opts) => {
      reads.push(Boolean(opts.pictures));
      return {
        title: '',
        author: '',
        pages: 2,
        fonts: {},
        ocrPages: 0,
        boards: null,
        paragraphs: [
          para(1),
          ...(opts.pictures
            ? [
                para(1, { placement: '6k1/5ppp/8/8/8/8/5PPP/3R2K1', turn: null, label: '1', caption: '' }),
                para(2, { placement: 'r3k2r/8/8/8/8/8/8/R3K2R', turn: 'b', label: '2', caption: 'Black to move' }),
                // (unreadable diagram, no kings: omitted from the list)
                para(2, { placement: '8/8/8/8/8/8/8/8', turn: null, label: '3', caption: '' }),
              ]
            : []),
        ],
      };
    };
    let res: Pages;
    try {
      res = (await (await post(sid, 'pages', { from: 1, to: 2 })).json()) as Pages;
    } finally {
      hold.book = null;
    }
    expect(reads).toEqual([false, true]);
    expect(res.games.map((g) => [g.title, g.moves, g.page])).toEqual([
      ['1', 0, 1],
      ['2 · Black to move', 0, 2],
    ]);
    expect(res.games[0].pgn).toContain('[SetUp "1"]');
    expect(res.games[0].pgn).toContain('[FEN "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1"]');
    expect(res.games[1].pgn).toContain('[FEN "r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1"]');
    expect(res.games[1].pgn).toContain('[Event "2 · Black to move"]');
  });

  it('διάγραμμα-εικόνα + κινήσεις μέσης παρτίδας (12...g6! 13.f3?!) σε 2 σελίδες: παρτίδα με moves > 0, FEN και σχόλια (όχι 0-move θέση)', async () => {
    const sid = await open();
    // Black pawn on g7 (g6 empty) and White pawn on f2 (f3 empty): 12...g6! 13.f3?! legal
    const posBeforeG6 = 'r1bq1rk1/ppp2ppp/2np1n2/4p3/2PPP3/2N5/PP2NPPP/R1BQK2R';
    const reads: boolean[] = [];
    hold.book = (opts) => {
      reads.push(Boolean(opts.pictures));
      return {
        title: 'Midgame Study',
        author: '',
        pages: 2,
        fonts: {},
        ocrPages: 0,
        boards: null,
        paragraphs: [
          { page: 1, indent: 0, heading: true, caption: false, runs: [{ text: 'Example 4', main: false }], text: 'Example 4' },
          ...(opts.pictures
            ? [{ page: 1, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement: posBeforeG6, turn: 'b' as const, label: null, caption: '' } }]
            : []),
          {
            page: 2,
            indent: 0,
            heading: false,
            caption: false,
            runs: [
              { text: '12...g6! ', main: true },
              { text: 'A flexible kingside setup. ', main: false },
              { text: '13.f3?! ', main: true },
              { text: 'Too passive here.', main: false },
            ],
            text: '12...g6! A flexible kingside setup. 13.f3?! Too passive here.',
          },
        ],
      };
    };
    let res: Pages;
    try {
      res = (await (await post(sid, 'pages', { from: 1, to: 2 })).json()) as Pages;
    } finally {
      hold.book = null;
    }
    expect(reads).toEqual([false, true]);
    expect(res.games).toHaveLength(1);
    expect(res.games[0].moves).toBeGreaterThan(0);
    const pgn = res.games[0].pgn.replace(/\s+/g, ' ');
    expect(pgn).toContain('[SetUp "1"]');
    expect(pgn).toContain(`[FEN "${posBeforeG6} b KQ - 0 12"]`);
    expect(pgn).toContain('12... g6 $1');
    expect(pgn).toContain('{A flexible kingside setup.}');
    expect(pgn).toContain('13. f3 $6');
    expect(pgn).toContain('{Too passive here.}');
  });

  it('κανονική παρτίδα από 1η κίνηση με ενδιάμεσα διαγράμματα-εικόνες: μένει 1 ενιαία παρτίδα (χωρίς 2ο πέρασμα)', async () => {
    const sid = await open();
    // Position after 3.Bb5 a6 (if it ran on the 1st pass with `pictures: true`, an intermediate diagram must not split the game)
    const midDiagram = 'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R';
    const reads: boolean[] = [];
    hold.book = (opts) => {
      reads.push(Boolean(opts.pictures));
      return {
        title: 'Opening Survey',
        author: '',
        pages: 2,
        fonts: {},
        ocrPages: 0,
        boards: null,
        paragraphs: [
          { page: 1, indent: 0, heading: true, caption: false, runs: [{ text: 'Game 1', main: false }], text: 'Game 1' },
          {
            page: 1,
            indent: 0,
            heading: false,
            caption: false,
            runs: [{ text: '1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 ', main: true }, { text: 'A classic opening position.', main: false }],
            text: '1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 A classic opening position.',
          },
          ...(opts.pictures
            ? [
                { page: 1, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement: midDiagram, turn: 'w' as const, label: null, caption: '' } },
                { page: 2, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement: 'r1bqkb1r/1ppp1ppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1', turn: 'b' as const, label: null, caption: '' } },
              ]
            : []),
          {
            page: 2,
            indent: 0,
            heading: false,
            caption: false,
            runs: [{ text: '4.Ba4 Nf6 5.O-O Be7 6.Re1 b5 7.Bb3 d6', main: true }],
            text: '4.Ba4 Nf6 5.O-O Be7 6.Re1 b5 7.Bb3 d6',
          },
        ],
      };
    };
    let res: Pages;
    try {
      res = (await (await post(sid, 'pages', { from: 1, to: 2 })).json()) as Pages;
    } finally {
      hold.book = null;
    }
    expect(reads).toEqual([false]);
    expect(res.games).toHaveLength(1);
    expect(res.games[0].moves).toBe(7);
    const pgn = res.games[0].pgn.replace(/\s+/g, ' ');
    expect(pgn).not.toContain('[SetUp "1"]');
    expect(pgn).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 {A classic opening position.} 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6');
  });

  it('απορρίπτει εύρος πάνω από 20 σελίδες, λάθος σελίδες και άγνωστη συνεδρία', async () => {
    const sid = await open();
    const big = await post(sid, 'pages', { from: 1, to: 21 });
    expect(big.status).toBe(400);
    expect(((await big.json()) as { error: string }).error).toMatch(/20 σελίδες/);
    for (const b of [{ from: 0, to: 1 }, { from: 3, to: 2 }, { from: 1.5, to: 2 }, {}]) expect((await post(sid, 'pages', b)).status, JSON.stringify(b)).toBe(400);
    expect((await post('xyz', 'pages', { from: 1, to: 1 })).status).toBe(404);
    expect((await post('xyz', 'cancel')).status).toBe(404);
  });

  it('«Ακύρωση»: η ανάγνωση σταματά και η συνεδρία μένει για άλλο εύρος', async () => {
    const sid = await open();
    hold.on = true;
    try {
      const entered = new Promise<void>((r) => (hold.entered = r));
      const reading = post(sid, 'pages', { from: 1, to: 1 });
      await entered;
      // second read in the same session while the first is running: 409
      expect((await post(sid, 'pages', { from: 1, to: 1 })).status).toBe(409);
      expect((await post(sid, 'cancel')).status).toBe(200);
      expect(await (await reading).json()).toMatchObject({ cancelled: true, games: [] });
    } finally {
      hold.on = false;
    }
    const again = (await (await post(sid, 'pages', { from: 1, to: 1 })).json()) as Pages;
    expect(again.games.length).toBeGreaterThan(0);
  });

  it('«close» σβήνει αμέσως το προσωρινό αρχείο και κλείνει τη συνεδρία', async () => {
    const sid = await open();
    const dir = jobDir(`pdf-${sid}`);
    expect(fs.existsSync(dir)).toBe(true);
    expect((await post(sid, 'close')).status).toBe(200);
    expect(fs.existsSync(dir)).toBe(false);
    expect((await post(sid, 'pages', { from: 1, to: 1 })).status).toBe(404);
    // again (e.g., also from `beforeunload`): not an error
    expect((await post(sid, 'close')).status).toBe(200);
  });
});

/** Minimal grayscale PNG (white), for snips. */
function makePng(w: number, h: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8; // 8-bit grayscale (type 0)
  const raw = Buffer.alloc((w + 1) * h, 255);
  for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0; // "None" filter on each scanline
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

describe('Απόκομμα: εισαγωγή περιοχών της προβολής PDF (POST /api/book/snip-import)', () => {
  const PNG = makePng(800, 200).toString('base64');
  const post = (body: unknown) => fetch(`${base}/api/book/snip-import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const para = (text: string, page: number, main = true) => ({ page, indent: 0, heading: false, caption: false, runs: [{ text, main }], text });
  const book = (paragraphs: unknown[]) => ({ title: '', author: '', pages: 2, fonts: {}, ocrPages: paragraphs.length, boards: null, paragraphs });
  type Snips = { games: Array<{ title: string; moves: number; pgn: string }>; cancelled?: boolean };
  let id = 0;
  const nextId = () => `t${++id}`;

  /** Import using `read` in place of `readPdfBook`; returns the temp PDF bytes and whether it was deleted afterward. */
  async function run(body: Record<string, unknown>, read: () => unknown) {
    let pdf: Buffer | null = null;
    let file = '';
    hold.book = (_opts, f) => {
      file = f;
      pdf = fs.readFileSync(f);
      return read();
    };
    try {
      const r = await post({ id: nextId(), name: 'Δοκιμή.pdf', ...body });
      return { status: r.status, res: (await r.json()) as Snips & { error?: string }, pdf: pdf as Buffer | null, removed: file !== '' && !fs.existsSync(path.dirname(file)) };
    } finally {
      hold.book = null;
    }
  }

  it('ένα απόκομμα: μία σελίδα-εικόνα στο προσωρινό PDF (μέγεθος από τα dpi), η παρτίδα για τη σκακιέρα, και το PDF σβήνεται', async () => {
    const { status, res, pdf, removed } = await run({ snips: [{ png: PNG, page: 52, dpi: 200 }] }, () => book([para('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6', 1)]));
    expect(status).toBe(200);
    const text = pdf!.toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('/Count 1');
    // 800 × 200 pixels at 200 dpi = 288 × 72 pt
    expect(text).toContain('/MediaBox [0 0 288.00 72.00]');
    expect(text).toContain('/Subtype /Image /Width 800 /Height 200 /ColorSpace /DeviceGray');
    expect(removed).toBe(true);
    expect(res.games).toHaveLength(1);
    expect(res.games[0]).toMatchObject({ title: 'Δοκιμή', moves: 3 });
    expect(res.games[0].pgn.replace(/\s+/g, ' ')).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6');
  });

  it('δύο αποκόμματα από δύο σελίδες: δύο σελίδες με τη σειρά τους και μία παρτίδα που συνεχίζει', async () => {
    const { res, pdf } = await run({ snips: [{ png: PNG, page: 52, dpi: 200 }, { png: makePng(400, 300).toString('base64'), page: 53, dpi: 50 }] }, () =>
      book([para('1.e4 e5 2.Nf3 Nc6', 1), para('3.Bb5 a6 4.Ba4 Nf6', 2)]),
    );
    const text = pdf!.toString('latin1');
    expect(text).toContain('/Count 2');
    // (dpi below 100: 100 dpi)
    expect(text.indexOf('/MediaBox [0 0 288.00 72.00]')).toBeLessThan(text.indexOf('/MediaBox [0 0 288.00 216.00]'));
    expect(res.games).toHaveLength(1);
    expect(res.games[0].moves).toBe(4);
    expect(res.games[0].pgn.replace(/\s+/g, ' ')).toContain('3. Bb5 a6 4. Ba4 Nf6');
  });

  it('«Από τη θέση της σκακιέρας»: οι κινήσεις αναλύονται από το startFen (διάγραμμα χωρίς id, με τον παίκτη του FEN)', async () => {
    const fen = 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3';
    let paragraphs: Array<{ diagram?: unknown }> = [];
    const { res } = await run({ snips: [{ png: PNG, page: 7, dpi: 200 }], startFen: fen }, () => book([para('3...a6 4.Ba4 Nf6 5.O-O Be7', 1)]));
    expect(res.games).toHaveLength(1);
    const pgn = res.games[0].pgn.replace(/\s+/g, ' ');
    expect(pgn).toContain('[SetUp "1"]');
    expect(pgn).toContain('[FEN "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 3"]');
    expect(pgn).toContain('3... a6 4. Ba4 Nf6 5. O-O Be7');
    // the diagram that comes first
    paragraphs = fromPosition([para('x', 4)], fen);
    expect(paragraphs[0].diagram).toEqual({ placement: 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R', turn: 'b', label: null, caption: '', fen });
    expect(paragraphs).toHaveLength(2);
  });

  it('«Από τη θέση της σκακιέρας» χωρίς αριθμό στην πρώτη κίνηση: ο αριθμός κίνησης και τα ροκέ της σκακιέρας', async () => {
    const fen = 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3';
    const { res } = await run({ snips: [{ png: PNG, page: 7, dpi: 200 }], startFen: fen }, () => book([para('a6 Ba4 Nf6 O-O Be7', 1)]));
    const pgn = res.games[0].pgn.replace(/\s+/g, ' ');
    // (was "1... a6 2. Ba4": the board's move number was getting lost)
    expect(pgn).toContain('[FEN "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 3"]');
    expect(pgn).toContain('3... a6 4. Ba4 Nf6 5. O-O Be7');
    // board without castling rights, with kings and rooks on home squares: text castling is not legal
    const noCastle = 'r3k2r/pppq1ppp/2n1bn2/3pp3/3PP3/2N1BN2/PPPQ1PPP/R3K2R w - - 4 9';
    const after = await run({ snips: [{ png: PNG, page: 7, dpi: 200 }], startFen: noCastle }, () => book([para('Qe2 Qe7 O-O-O', 1)]));
    const pgn2 = after.res.games[0].pgn.replace(/\s+/g, ' ');
    expect(pgn2).toContain('[FEN "r3k2r/pppq1ppp/2n1bn2/3pp3/3PP3/2N1BN2/PPPQ1PPP/R3K2R w - - 0 9"]');
    expect(pgn2).toContain('9. Qe2 Qe7');
    expect(pgn2).not.toContain('10. O-O-O');
  });

  it('ελληνικά γράμματα κομματιών (Ρ Β Π Α Ι): κινήσεις, όχι σχόλιο', async () => {
    const { res } = await run({ snips: [{ png: PNG, page: 1, dpi: 200 }] }, () => book([para('1.e4 e5 2.Ιf3 Ιc6 3.Αb5 a6 4.Αa4 Ιf6 5.Ρe2 b5 6.Αb3 Βe7 7.d3 Πb8', 1)]));
    expect(res.games[0].pgn.replace(/\s+/g, ' ')).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. Ke2 b5 6. Bb3 Qe7 7. d3 Rb8');
    expect(res.games[0].moves).toBe(7);
  });

  it('«Από τη θέση της σκακιέρας» με fullmove 1 και κείμενο από το 72…: κύρια γραμμή, βαριάντα, διάγραμμα ανάλυσης, συνέχεια', async () => {
    // diagram with Black to move (from the board: fullmove 1) → prose → bold 72…♖f7?? → variation → second
    // diagram (analysis, image) → continuation of the main line 73.♔xa6
    const fen = '8/1KP5/p7/8/6k1/8/5r2/2R5 b - - 0 1';
    const runs = (...r: Array<[string, boolean]>) => ({ page: 1, indent: 0, heading: false, caption: false, runs: r.map(([text, main]) => ({ text, main })), text: r.map((x) => x[0]).join('') });
    const analysis = { ...runs(), diagram: { placement: '2R5/1K6/p7/8/8/5k2/8/8', turn: 'w', label: null, caption: '', id: 0 } };
    const { res } = await run({ snips: [{ png: PNG, page: 1, dpi: 200 }], startFen: fen }, () =>
      book([
        runs(['Black has to find the only move in this ending.', false]),
        runs(['72...♖f7??', true], [' A blunder. Correct was 72...♖f8! 73.c8♕+ ♖xc8 74.♖xc8 ♔f3 and Black holds.', false]),
        analysis,
        runs(['73.♔xa6 ♖xc7 74.♖xc7 ♔f3 75.♖f7+', true], [' and White wins.', false]),
      ]),
    );
    expect(res.games).toHaveLength(1);
    const pgn = res.games[0].pgn.replace(/\s+/g, ' ');
    expect(pgn).toContain('[FEN "8/1KP5/p7/8/6k1/8/5r2/2R5 b - - 0 72"]');
    expect(pgn).toContain('72... Rf7 $4 {A blunder.} ({Correct was} 72... Rf8 $1 73. c8=Q+ Rxc8 74. Rxc8 Kf3 {and Black holds.}) 73. Kxa6 Rxc7 74. Rxc7 Kf3 75. Rf7+');
    // (6 plies of the main line)
    expect(res.games[0].moves).toBe(3);
  });

  it('έξυπνη αρχική θέση (startMode: auto / board / start) στο snip-import', async () => {
    const midFen = 'r1bq1rk1/ppp1bppp/2np1n2/4p3/4P3/2NP4/PPP1BPPP/R1BQNRK1 w - - 0 14';
    const mid = await run({ snips: [{ png: PNG, page: 1, dpi: 200 }], startFen: midFen, startMode: 'auto' }, () => book([para('14.f4 exf4 15.Bxf4', 1)]));
    expect((mid.res as { usedBoard?: boolean }).usedBoard).toBe(true);
    expect(mid.res.games[0].pgn.replace(/\s+/g, ' ')).toContain('14. f4 exf4 15. Bxf4');

    const opening = await run({ snips: [{ png: PNG, page: 1, dpi: 200 }], startFen: midFen, startMode: 'auto' }, () => book([para('1.d4 d5 2.c4 e6', 1)]));
    expect((opening.res as { usedBoard?: boolean }).usedBoard).toBe(false);
    expect(opening.res.games[0].pgn).not.toContain('[FEN ');
    expect(opening.res.games[0].pgn.replace(/\s+/g, ' ')).toContain('1. d4 d5 2. c4 e6');

    const forcedStart = await run({ snips: [{ png: PNG, page: 1, dpi: 200 }], startFen: midFen, startMode: 'start' }, () => book([para('14.f4 exf4 15.Bxf4', 1)]));
    expect((forcedStart.res as { usedBoard?: boolean }).usedBoard).toBe(false);
    expect(forcedStart.res.games).toHaveLength(0);

    const forcedBoard = await run({ snips: [{ png: PNG, page: 1, dpi: 200 }], startFen: midFen, startMode: 'board' }, () => book([para('14.f4 exf4 15.Bxf4', 1)]));
    expect((forcedBoard.res as { usedBoard?: boolean }).usedBoard).toBe(true);
    expect(forcedBoard.res.games[0].pgn.replace(/\s+/g, ' ')).toContain('14. f4 exf4 15. Bxf4');
  });

  describe('ψηφιακό PDF: το κείμενο του PDF μέσα στο ορθογώνιο (box από πάνω αριστερά, 0–1)', () => {
    // two columns: on the left the end of a game (from a diagram, Black to move), on the right another game
    const COLUMNS = makePdf([
      { text: 'Black has to find the only move in this ending.', x: 40, y: 740 },
      { text: '72...Rf7??', bold: true, x: 40, y: 716 },
      { text: 'A blunder. Correct was 72...Rf8! 73.c8Q+ Rxc8', x: 96, y: 716 },
      { text: '74.Rxc8 Kf3 and Black holds the draw.', x: 40, y: 704 },
      { text: '73.Kxa6 Rxc7 74.Rxc7 Kf3 75.Rf7+', bold: true, x: 40, y: 680 },
      { text: '1.e4 e5 2.Nf3 Nc6 3.Bb5 a6', bold: true, x: 330, y: 740 },
      { text: 'The Spanish game, with plans for both sides.', x: 330, y: 728 },
    ]);
    const FEN = '8/1KP5/p7/8/6k1/8/5r2/2R5 b - - 0 1';
    // (612 × 792 pt page: left column x 40-300, right 330-580, text from y 740 down to 680, i.e. 52-112 pt from top)
    const LEFT = { x: 0.05, y: 0.04, w: 0.43, h: 0.11 };
    const RIGHT = { x: 0.52, y: 0.04, w: 0.45, h: 0.05 };
    const EMPTY = { x: 0.05, y: 0.6, w: 0.9, h: 0.3 };
    let sid = '';
    beforeAll(async () => {
      const r = await fetch(`${base}/api/book/pdf-session?name=${encodeURIComponent('Δοκιμή.pdf')}`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: new Uint8Array(COLUMNS) });
      sid = ((await r.json()) as { sid: string }).sid;
      created.push(`pdf-${sid}`);
    });
    /** the snip with `boxes` rectangles (page 1); `image`: whether it was read from the image (with "1.d4 d5") */
    const snip = async (boxes: Array<typeof LEFT>, more: Record<string, unknown> = {}) => {
      let image = false;
      const { res } = await run({ sid, snips: boxes.map((box) => ({ png: PNG, page: 1, dpi: 200, box })), ...more }, () => {
        image = true;
        return book([para('1.d4 d5', 1)]);
      });
      return { image, games: res.games, pgn: res.games[0]?.pgn.replace(/\s+/g, ' ') ?? '' };
    };

    it('το ορθογώνιο κόβει ακριβώς τη σωστή περιοχή (το y της σελίδας είναι προς τα πάνω, του box προς τα κάτω)', () => {
      // text with baseline 740 pt from bottom, size 10: 52 pt from top, i.e. ~0.06 of the page
      const it = { str: 'x', x: 40, y: 740, w: 100, size: 10, font: 'F1' };
      expect(insideBox({ x: 0, y: 0, w: 0.5, h: 0.1 }, 612, 792)(it)).toBe(true);
      expect(insideBox({ x: 0, y: 0.9, w: 0.5, h: 0.1 }, 612, 792)(it)).toBe(false);
      expect(insideBox({ x: 0.5, y: 0, w: 0.5, h: 0.1 }, 612, 792)(it)).toBe(false);
      // diagram: y is its top edge (here 200 pt × 200 pt, from 92 to 292 pt from top)
      const d = { ...it, y: 700, w: 200, diagram: { placement: '8/8/8/8/8/8/8/8', turn: null, label: null, caption: '' } };
      expect(insideBox({ x: 0, y: 0.1, w: 0.5, h: 0.3 }, 612, 792)(d)).toBe(true);
      expect(insideBox({ x: 0, y: 0.5, w: 0.5, h: 0.3 }, 612, 792)(d)).toBe(false);
    });

    it('αριστερή στήλη από τη θέση της σκακιέρας: κύρια γραμμή από τα έντονα, βαριάντα και σχόλια, χωρίς τη δεξιά στήλη και χωρίς OCR', async () => {
      const { image, games, pgn } = await snip([LEFT], { startFen: FEN });
      expect(image).toBe(false);
      expect(games).toHaveLength(1);
      expect(pgn).toContain('[FEN "8/1KP5/p7/8/6k1/8/5r2/2R5 b - - 0 72"]');
      expect(pgn).toContain('72... Rf7 $4');
      expect(pgn).toContain('72... Rf8 $1 73. c8=Q+ Rxc8 74. Rxc8 Kf3');
      expect(pgn).toContain('73. Kxa6 Rxc7 74. Rxc7 Kf3 75. Rf7+');
      expect(pgn).toContain('{');
      expect(pgn).not.toMatch(/Nf3|Spanish/);
    });

    it('δεξιά στήλη: μόνο η άλλη παρτίδα', async () => {
      const { image, pgn } = await snip([RIGHT]);
      expect(image).toBe(false);
      expect(pgn).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6');
      expect(pgn).not.toMatch(/Kxa6|Rf7/);
    });

    it('«Μόνο κινήσεις»: χωρίς σχόλια, με τη βαριάντα και τα !! ! ? ??', async () => {
      const { pgn } = await snip([LEFT], { startFen: FEN, movesOnly: true });
      expect(pgn).not.toContain('{');
      expect(pgn).toContain('72... Rf7 $4 (72... Rf8 $1 73. c8=Q+ Rxc8 74. Rxc8 Kf3) 73. Kxa6');
    });

    it('ορθογώνιο χωρίς κείμενο ή απόκομμα χωρίς box: από την εικόνα, όπως πριν', async () => {
      expect((await snip([EMPTY])).image).toBe(true);
      expect((await snip([LEFT, EMPTY])).image).toBe(true);
      const nobox = await run({ sid, snips: [{ png: PNG, page: 1, dpi: 200 }] }, () => book([para('1.d4 d5', 1)]));
      expect(nobox.res.games[0].pgn).toContain('1. d4 d5');
    });

    it('συνεδρία που έκλεισε: 404, για να ανέβει ξανά το PDF', async () => {
      const bad = await run({ sid: 'κλειστή', snips: [{ png: PNG, page: 1, dpi: 200, box: LEFT }] }, () => book([]));
      expect(bad.status).toBe(404);
    });
  });

  describe('ψηφιακό PDF με κινήσεις που σταματούν νωρίς (σύμβολα κομματιών που δεν διαβάζονται): και από την εικόνα', () => {
    // "1.e4 e5" followed by pieces from a font that PDF text maps to other letters: everything remained a comment
    const GARBLED = makePdf([
      { text: 'The opening moves of the Spanish game, as played in the main line:' },
      { text: '1.e4 e5 2.Mf3 Mc6 3.Lb5 a6 4.La4 Mf6 5.O-O Le7', bold: true },
      { text: 'and both sides have developed their pieces quickly and well.' },
    ]);
    const FULL = '1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7';
    const BOX = { x: 0, y: 0, w: 1, h: 0.2 };
    let sid = '';
    beforeAll(async () => {
      const r = await fetch(`${base}/api/book/pdf-session?name=${encodeURIComponent('Σύμβολα.pdf')}`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: new Uint8Array(GARBLED) });
      sid = ((await r.json()) as { sid: string }).sid;
      created.push(`pdf-${sid}`);
    });
    const snip = (read: () => unknown) => run({ sid, snips: [{ png: PNG, page: 1, dpi: 200, box: BOX }] }, read);

    it('η εικόνα δίνει περισσότερες κινήσεις: μένει αυτή', async () => {
      const { res } = await snip(() => book([para(FULL, 1)]));
      expect(res.games).toHaveLength(1);
      expect(res.games[0].moves).toBe(5);
      expect(res.games[0].pgn.replace(/\s+/g, ' ')).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7');
    });

    it('η εικόνα δίνει λιγότερες κινήσεις ή δεν διαβάζεται: μένει το κείμενο του PDF', async () => {
      const worse = await snip(() => book([para('1.e4', 1)]));
      expect(worse.res.games[0].pgn.replace(/\s+/g, ' ')).toContain('1. e4 e5 {2.Mf3');
      const failed = await snip(() => {
        throw new Error('OCR');
      });
      expect(failed.status).toBe(200);
      expect(failed.res.games[0].pgn.replace(/\s+/g, ' ')).toContain('1. e4 e5 {2.Mf3');
    });
  });

  it('όρια: πλήθος και μέγεθος αποκομμάτων, χαλασμένο PNG, λάθος FEN, χωρίς ταυτότητα', async () => {
    const snip = { png: PNG, page: 1, dpi: 200 };
    const error = async (body: Record<string, unknown>) => {
      const r = await post({ id: nextId(), ...body });
      return { status: r.status, error: ((await r.json()) as { error: string }).error };
    };
    expect(await error({ snips: Array(9).fill(snip) })).toMatchObject({ status: 400, error: expect.stringMatching(/8 αποκόμματα/) });
    expect(await error({ snips: [] })).toMatchObject({ status: 400 });
    // (size is checked from the base64 string, before decoding)
    expect(await error({ snips: [{ ...snip, png: 'A'.repeat(11_200_000) }] })).toMatchObject({ status: 413, error: expect.stringMatching(/#1 είναι πολύ μεγάλο/) });
    expect(await error({ snips: Array(5).fill({ ...snip, png: 'A'.repeat(9_400_000) }) })).toMatchObject({ status: 413, error: expect.stringMatching(/όλα μαζί/) });
    expect(await error({ snips: [snip, { ...snip, png: Buffer.from('όχι PNG').toString('base64') }] })).toMatchObject({ status: 400, error: expect.stringMatching(/#2 δεν διαβάζεται/) });
    expect(await error({ snips: [snip], startFen: 'όχι θέση' })).toMatchObject({ status: 400, error: expect.stringMatching(/θέση της σκακιέρας/) });
    expect((await post({ snips: [snip] })).status).toBe(400);
  });

  it('«Ακύρωση»: η ανάγνωση σταματά και το προσωρινό PDF σβήνεται', async () => {
    hold.on = true;
    let file = '';
    hold.book = (_opts, f) => {
      file = f;
      return book([]);
    };
    try {
      const entered = new Promise<void>((r) => (hold.entered = r));
      const reading = post({ id: 'cancel-me', snips: [{ png: PNG, page: 1, dpi: 200 }] });
      await entered;
      expect((await post({ id: 'cancel-me', snips: [{ png: PNG, page: 1, dpi: 200 }] })).status).toBe(409);
      expect((await fetch(`${base}/api/book/snip-import/cancel-me/cancel`, { method: 'POST' })).status).toBe(200);
      expect(await (await reading).json()).toMatchObject({ cancelled: true, games: [] });
    } finally {
      hold.on = false;
      hold.book = null;
    }
    expect(file).not.toBe('');
    expect(fs.existsSync(path.dirname(file))).toBe(false);
  });
});

/** A request without fetch's URL normalization (which would strip ".." before reaching the server). */
function rawGet(p: string): Promise<{ status: number; type: string; body: Buffer }> {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const req = httpGet({ host: u.hostname, port: u.port, path: p }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, type: String(res.headers['content-type'] ?? ''), body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
  });
}

describe('/api/pdfjs: τα αρχεία του pdf.js για την προβολή PDF (χωρίς internet)', () => {
  it('δίνει τα wasm, τους χάρτες χαρακτήρων και τις βασικές γραμματοσειρές με τον σωστό τύπο', async () => {
    const wasm = await rawGet('/api/pdfjs/wasm/openjpeg.wasm');
    expect(wasm.status).toBe(200);
    expect(wasm.type).toBe('application/wasm');
    expect(wasm.body.subarray(0, 4)).toEqual(Buffer.from([0, 0x61, 0x73, 0x6d])); // «\0asm»
    expect((await rawGet('/api/pdfjs/wasm/jbig2.wasm')).status).toBe(200);
    expect((await rawGet('/api/pdfjs/cmaps/78-EUC-H.bcmap')).status).toBe(200);
    expect((await rawGet('/api/pdfjs/standard_fonts/FoxitDingbats.pfb')).status).toBe(200);
  });

  it('τίποτε έξω από τους τρεις φακέλους: «..», «\», κωδικοποιημένα, άλλοι φάκελοι και τύποι', async () => {
    for (const p of [
      '/api/pdfjs/wasm/..%2Fpackage.json',
      '/api/pdfjs/wasm/%2e%2e%2fpackage.json',
      '/api/pdfjs/wasm/..%5Cpackage.json',
      '/api/pdfjs/wasm/%2e%2e%5c%2e%2e%5cpackage.json',
      '/api/pdfjs/wasm/../../package.json',
      '/api/pdfjs/..%2Flegacy/pdf.mjs',
      '/api/pdfjs/legacy/pdf.mjs',
      '/api/pdfjs/build/pdf.worker.mjs',
      '/api/pdfjs/wasm/LICENSE_JBIG2',
      '/api/pdfjs/wasm/.hidden.wasm',
      '/api/pdfjs/wasm/missing.wasm',
    ]) {
      const r = await rawGet(p);
      expect(r.status, p).not.toBe(200);
    }
  });
});
