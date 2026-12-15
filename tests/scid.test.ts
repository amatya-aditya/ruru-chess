import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ScidDatabase, decodeScidGame, scidDateToPgn, scidEcoToString } from '../src/server/formats/scid.ts';
import { importAny, importScid, sevenZipPath } from '../src/server/db/importer.ts';
import { GameDatabase } from '../src/server/db/store.ts';
import { decodeGame } from '../src/core/codec.ts';
import { writeMovetext } from '../src/core/pgn.ts';

/** .sg4 / .sg5 record: tags, flags, moves (piece << 4 | code), and comments at the end. */
const record = (...bytes: Array<number | string>) =>
  Buffer.concat(bytes.map((b) => (typeof b === 'string' ? Buffer.from(`${b}\0`, 'utf8') : Buffer.from([b]))));

const pgnOf = (buf: Buffer) => {
  const g = decodeScidGame(buf);
  expect(g.error).toBeNull();
  return { g, text: writeMovetext(decodeGame(g.tokens, g.comments, g.startFen ?? undefined)).replace(/\s+/g, ' ').replace(/ \*$/, '').trim() };
};

/** Unsigned LEB128 varint encoder for .sn5 namebase entries. */
function encodeVarint(v: bigint): Buffer {
  const out: number[] = [];
  let n = v;
  do {
    let byte = Number(n & 0x7fn);
    n >>= 7n;
    if (n > 0n) byte |= 0x80;
    out.push(byte);
  } while (n > 0n);
  return Buffer.from(out);
}

/** Encodes a Scid 5 .sn5 file: headerless stream of varint((len << 3) | nameType) + UTF-8 string. */
function encodeSn5(entries: Array<[number, string]>): Buffer {
  return Buffer.concat(
    entries.map(([nt, str]) => {
      const data = Buffer.from(str, 'utf8');
      const header = encodeVarint((BigInt(data.length) << 3n) | BigInt(nt));
      return Buffer.concat([header, data]);
    }),
  );
}

interface Si5Spec {
  white: number;
  black: number;
  event: number;
  site: number;
  round: number;
  chess960?: boolean;
  whiteElo?: number;
  blackElo?: number;
  date?: number;
  eventDate?: number;
  plies?: number;
  deleted?: boolean;
  offset: number;
  length: number;
  result?: number;
  eco?: number;
  ratings?: [number, number, number];
}

/** Encodes a single 56-byte Scid 5 .si5 index entry (12 little-endian uint32 + 8-byte home_pawn). */
function encodeSi5Entry(e: Si5Spec): Buffer {
  const b = Buffer.alloc(56);
  const [cr, vr, nr] = e.ratings ?? [0, 0, 0];
  const w0 = (((cr & 0xf) << 28) | (e.white & 0x0fffffff)) >>> 0;
  const w1 = (((vr & 0xf) << 28) | (e.black & 0x0fffffff)) >>> 0;
  const w2 = (((nr & 0xf) << 28) | (e.event & 0x0fffffff)) >>> 0;
  const w3 = e.site >>> 0;
  const w4 = (((e.chess960 ? 1 : 0) << 31) | (e.round & 0x7fffffff)) >>> 0;
  const w5 = ((((e.whiteElo ?? 0) & 0xfff) << 20) | ((e.date ?? 0) & 0xfffff)) >>> 0;
  const w6 = ((((e.blackElo ?? 0) & 0xfff) << 20) | ((e.eventDate ?? 0) & 0xfffff)) >>> 0;
  const flags = e.deleted ? 1 << 3 : 0;
  const w7 = ((((e.plies ?? 0) & 0x3ff) << 22) | (flags & 0x3fffff)) >>> 0;
  const offsetHi = Math.floor(e.offset / 4294967296);
  const offsetLo = (e.offset - offsetHi * 4294967296) >>> 0;
  const w8 = (((e.length & 0x1ffff) << 15) | (offsetHi & 0x7fff)) >>> 0;
  const w9 = offsetLo >>> 0;
  const w11 = ((((e.result ?? 0) & 0x03) << 16) | ((e.eco ?? 0) & 0xffff)) >>> 0;
  b.writeUInt32LE(w0, 0);
  b.writeUInt32LE(w1, 4);
  b.writeUInt32LE(w2, 8);
  b.writeUInt32LE(w3, 12);
  b.writeUInt32LE(w4, 16);
  b.writeUInt32LE(w5, 20);
  b.writeUInt32LE(w6, 24);
  b.writeUInt32LE(w7, 28);
  b.writeUInt32LE(w8, 32);
  b.writeUInt32LE(w9, 36);
  b.writeUInt32LE(0, 40);
  b.writeUInt32LE(w11, 44);
  return b;
}

describe('βάσεις Scid (.sg4)', () => {
  it('κινήσεις, NAG, σχόλιο και βαριάντα με τη σειρά της PGN', () => {
    // 1.e4 e5 $1 {καλό} (1...c5) 2.Nf3 - pawn e2 = piece 12, double push = 15; knight g1 = 6, +15 = code 7
    const { g, text } = pgnOf(record(0, 0, 0xcf, 0xcf, 11, 1, 12, 13, 0xaf, 14, 0x67, 15, 'καλό'));
    expect(text).toBe('1. e4 e5 $1 {καλό} (1... c5) 2. Nf3');
    expect(g.plies).toBe(3);
  });

  it('ροκέ, αιχμαλωσία (το τελευταίο κομμάτι παίρνει τη θέση) και διαγώνια κίνηση βασίλισσας σε δύο bytes', () => {
    const { text } = pgnOf(
      record(
        0, 0,
        0xcf, // 1.e4 (pawn 12, double push)
        0xbf, // 1...d5 (d7 pawn = 11)
        0xc0, // 2.exd5 (+7) - the h7 pawn (15) takes slot 11
        0x4c, // 2...Qxd5 (queen 4, vertically to rank 5: 8 + 4) - the h2 pawn (15) takes slot 12
        0x28, // 3.Nc3 (knight 2, +17)
        0x40, // 3...Qa5 (horizontally to file a)
        0x67, // 4.Nf3
        0x61, // 4...Nf6 (−17)
        0x5a, // 5.Bc4 (diagonally up-left: 8 + file c)
        0x3e, // 5...Bg4 (down-right: 8 + file g)
        0x0a, // 6.O-O (king 0, code 10)
        0xc1, // 6...e6
        0x74, // 7.Re1 (rook 7 is now on f1)
        0x22, // 7...Nc6 (−15)
        0xc1, // 8.h3 (slot 12 = h2 pawn)
        0x35, // 8...Bxf3 (down-left) - the g2 pawn (14) takes slot 6
        0x43, 64 + 21, // 9.Qxf3 (diagonal: code = its file, second byte 64 + f3)
        0xb1, // 9...h6 (slot 11 = h7 pawn)
        0x6f, // 10.g4 (slot 6 = g2 pawn)
        15,
      ),
    );
    expect(text).toBe('1. e4 d5 2. exd5 Qxd5 3. Nc3 Qa5 4. Nf3 Nf6 5. Bc4 Bg4 6. O-O e6 7. Re1 Nc6 8. h3 Bxf3 9. Qxf3 h6 10. g4');
  });

  it('ημερομηνίες και ECO όπως στο Scid', () => {
    expect(scidDateToPgn((2013 << 9) | (6 << 5) | 8)).toBe('2013.06.08');
    expect(scidDateToPgn(2013 << 9)).toBe('2013.??.??');
    expect(scidDateToPgn(0)).toBe('????.??.??');
    expect(scidEcoToString(0)).toBe('');
    expect(scidEcoToString(1)).toBe('A00');
    expect(scidEcoToString(132)).toBe('A01');
    expect(scidEcoToString((1 * 100 + 12) * 131 + 1)).toBe('B12');
  });

  it('χαλασμένη εγγραφή: σφάλμα, όχι εξαίρεση', () => {
    expect(decodeScidGame(record(0, 0, 0x5f)).error).toBeTruthy();
    expect(decodeScidGame(Buffer.from([0, 0, 0xcf])).error).toBe('Λείπει το τέλος της παρτίδας');
  });
});

/** Builds a sample 3-game Scid 5 database (.si5/.sn5/.sg5) inside dir and returns its base path and expected Chess960 FEN. */
function writeSampleScid5(dir: string): { base: string; c960Fen: string; g0Len: number } {
  const base = path.join(dir, 'sample');
  // Game 0: standard game with variation, NAG, comment
  const g0 = record(0, 0, 0xcf, 0xcf, 11, 1, 12, 13, 0xaf, 14, 0x67, 15, 'καλό');
  // Game 1: deleted short game 1. d4 d5
  const g1 = record(0, 0, 0xbf, 0xbf, 15);
  // Game 2: Chess960 game with extreme castling:
  // White: Kg1 + Rh1 (O-O keeps king on g1, moves rook h1 -> f1); Black: Kb8 + Ra8 (O-O-O moves king b8 -> c8, rook a8 -> d8)
  // White pieces in FEN scan order: a2..e2,g2,h2 (7 pawns -> slots 0..6), g1 King (swaps with slot 0 -> slot 0, a2 -> slot 7), h1 Rook (slot 8)
  // Black pieces in FEN scan order: a8 Rook (slot 0), b8 King (swaps with slot 0 -> slot 0, a8 Rook -> slot 1), a7..c7,e7..h7 pawns (slots 2..8)
  const c960Fen = 'rk6/ppp1pppp/8/8/8/8/PPPPP1PP/6KR w Ha - 0 1';
  // 1. O-O (0x0a) 1... O-O-O (0x09) 2. Rf4 (white rook slot 8, vertical to rank 4: code = 8 + 3 = 11 -> 0x8b) 2... Rd5 (black rook slot 1, vertical to rank 5: code = 8 + 4 = 12 -> 0x1c)
  const g2 = record(0, 1, c960Fen, 0x0a, 0x09, 0x8b, 0x1c, 15);

  const sg5 = Buffer.concat([g0, g1, g2]);
  const sn5 = encodeSn5([
    [4, 'description=Scid 5 test database with UTF-8'],
    [0, 'Μπανίκας, Χρήστος'], // >15 UTF-8 bytes -> multi-byte LEB128 varint
    [0, 'Kasparov, Garry'],
    [1, 'Ελληνικό Πρωτάθλημα Σκακιού 2026'], // multi-byte LEB128 varint
    [2, 'Θεσσαλονίκη'],
    [3, '7.1'],
    [3, '8'],
  ]);
  const si5 = Buffer.concat([
    encodeSi5Entry({
      white: 0,
      black: 1,
      event: 0,
      site: 0,
      round: 0,
      whiteElo: 2610,
      blackElo: 2812,
      date: (2026 << 9) | (11 << 5) | 15,
      eventDate: (2026 << 9) | (11 << 5) | 10,
      plies: 3,
      offset: 0,
      length: g0.length,
      result: 1,
      eco: (1 * 100 + 12) * 131 + 1, // B12
      ratings: [5, 3, 2],
    }),
    encodeSi5Entry({
      white: 1,
      black: 0,
      event: 0,
      site: 0,
      round: 1,
      date: (2026 << 9) | (11 << 5) | 16,
      plies: 2,
      deleted: true,
      offset: g0.length,
      length: g1.length,
      result: 3,
    }),
    encodeSi5Entry({
      white: 0,
      black: 1,
      event: 0,
      site: 0,
      round: 1,
      chess960: true,
      whiteElo: 2610,
      blackElo: 2812,
      date: (2026 << 9) | (11 << 5) | 17,
      plies: 4,
      offset: g0.length + g1.length,
      length: g2.length,
      result: 2,
    }),
  ]);

  fs.writeFileSync(`${base}.si5`, si5);
  fs.writeFileSync(`${base}.sn5`, sn5);
  fs.writeFileSync(`${base}.sg5`, sg5);
  return { base, c960Fen, g0Len: g0.length };
}

describe('βάσεις Scid 5 (.si5 / .sn5 / .sg5)', () => {
  it('διαβάζει .si5/.sn5/.sg5 με UTF-8 ελληνικά, multi-byte LEB128 varint, DB_INFO, EventDate, deleted και Chess960 ροκέ', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-scid5-read-'));
    try {
      const { base, c960Fen, g0Len } = writeSampleScid5(dir);
      const sc = new ScidDatabase(`${base}.si5`);
      try {
        expect(sc.version).toBe(500);
        expect(sc.count).toBe(3);
        expect(sc.missing).toEqual([]);

        const r0 = sc.record(0);
        expect(r0.deleted).toBe(false);
        expect(r0.offset).toBe(0);
        expect(r0.length).toBe(g0Len);
        expect(sc.headers(r0)).toEqual({
          Event: 'Ελληνικό Πρωτάθλημα Σκακιού 2026',
          Site: 'Θεσσαλονίκη',
          Date: '2026.11.15',
          EventDate: '2026.11.10',
          Round: '7.1',
          White: 'Μπανίκας, Χρήστος',
          Black: 'Kasparov, Garry',
          Result: '1-0',
          WhiteElo: '2610',
          BlackElo: '2812',
          ECO: 'B12',
        });
        const d0 = sc.decodeGame(r0);
        expect(d0.error).toBeNull();
        expect(writeMovetext(decodeGame(d0.tokens, d0.comments)).replace(/\s+/g, ' ').replace(/ \*$/, '').trim()).toBe('1. e4 e5 $1 {καλό} (1... c5) 2. Nf3');

        const r1 = sc.record(1);
        expect(r1.deleted).toBe(true);
        expect(r1.offset).toBe(g0Len);
        expect(sc.headers(r1).Result).toBe('1/2-1/2');

        const r2 = sc.record(2);
        expect(r2.chess960).toBe(true);
        expect(sc.headers(r2).Variant).toBe('Chess960');
        expect(sc.headers(r2).Result).toBe('0-1');
        const d2 = sc.decodeGame(r2);
        expect(d2.error).toBeNull();
        expect(d2.startFen).toBe(c960Fen);
        expect(writeMovetext(decodeGame(d2.tokens, d2.comments, d2.startFen ?? undefined)).replace(/\s+/g, ' ').replace(/ \*$/, '').trim()).toBe('1. O-O O-O-O 2. Rf4 Rd5');
      } finally {
        sc.close();
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('εισάγει .si5 σε SQLite (με ευρετήριο) και από .zip αρχειοθήκη', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-scid5-imp-'));
    try {
      const { base, c960Fen } = writeSampleScid5(dir);

      // Full importAny into real SQLite GameDatabase
      const dbFile = path.join(dir, 'imported.kbdb');
      const db = new GameDatabase(dbFile, { create: true });
      try {
        const res = await importAny(`${base}.si5`, db, path.join(dir, 'imported'));
        expect(res.phase).toBe('done');
        expect(res.games).toBe(3);
        expect(res.errors).toBe(0);
        expect(db.count()).toBe(3);
        const stored0 = db.getGame(1)!;
        expect(stored0.headers.White).toBe('Μπανίκας, Χρήστος');
        expect(stored0.headers.EventDate).toBe('2026.11.10');
        expect(stored0.headers.ECO).toBe('B12');
        const stored1 = db.getGame(2)!;
        expect((stored1.row.flags & 0x100) !== 0).toBe(true);
        const stored2 = db.getGame(3)!;
        expect(stored2.headers.Variant).toBe('Chess960');
        expect(stored2.fen).toBe(c960Fen);
        expect(writeMovetext(decodeGame(stored2.tokens, stored2.comments, stored2.fen ?? undefined)).replace(/\s+/g, ' ').replace(/ \*$/, '').trim()).toBe('1. O-O O-O-O 2. Rf4 Rd5');
      } finally {
        db.close();
      }

      // Import .si5/.sn5/.sg5 packed inside a .zip archive
      const zipPath = path.join(dir, 'scid5.zip');
      const z = spawnSync(sevenZipPath(), ['a', '-tzip', zipPath, `${base}.si5`, `${base}.sn5`, `${base}.sg5`], { windowsHide: true });
      expect(z.status).toBe(0);
      const dbZipFile = path.join(dir, 'fromzip.kbdb');
      const dbZip = new GameDatabase(dbZipFile, { create: true });
      try {
        const resZip = await importAny(zipPath, dbZip, path.join(dir, 'fromzip'), { skipIndex: true });
        expect(resZip.phase).toBe('done');
        expect(resZip.games).toBe(3);
        expect(dbZip.count()).toBe(3);
      } finally {
        dbZip.close();
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);

  it('υπολογίζει σωστά 47-bit offset πάνω από 4 GB στο .si5', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-scid5-off-'));
    try {
      const base = path.join(dir, 'big');
      const bigOffset = 2 * 4294967296 + 123456;
      fs.writeFileSync(`${base}.si5`, encodeSi5Entry({ white: 0, black: 0, event: 0, site: 0, round: 0, offset: bigOffset, length: 42 }));
      fs.writeFileSync(`${base}.sn5`, Buffer.alloc(0));
      fs.writeFileSync(`${base}.sg5`, Buffer.alloc(0));
      const sc = new ScidDatabase(`${base}.si5`);
      try {
        const r = sc.record(0);
        expect(r.offset).toBe(bigOffset);
        expect(r.length).toBe(42);
      } finally {
        sc.close();
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('σφάλματα σε ελλιπή .sn5/.sg5, λάθος .si4 ως .si5 και χαλασμένο .sn5', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-scid5-err-'));
    try {
      // Missing .sn5 and .sg5
      const missingSi5 = path.join(dir, 'only.si5');
      fs.writeFileSync(missingSi5, encodeSi5Entry({ white: 0, black: 0, event: 0, site: 0, round: 0, offset: 0, length: 5 }));
      const sc = new ScidDatabase(missingSi5);
      expect(sc.missing).toEqual(['.sn5', '.sg5']);
      expect(sc.decodeGame(sc.record(0)).error).toBe('Λείπει το αρχείο παρτίδων (.sg5)');
      sc.close();

      const db = new GameDatabase(path.join(dir, 'err.kbdb'), { create: true });
      try {
        await expect(importScid(missingSi5, db, path.join(dir, 'err'))).rejects.toThrow(/\.sn5/);
      } finally {
        db.close();
      }

      // .si4 header renamed to .si5
      const fakeSi5 = path.join(dir, 'fake.si5');
      fs.writeFileSync(fakeSi5, Buffer.from('Scid.si\0' + 'x'.repeat(60), 'latin1'));
      expect(() => new ScidDatabase(fakeSi5)).toThrow(/Scid 4/);

      // Truncated .si5 (< 56 bytes)
      const shortSi5 = path.join(dir, 'short.si5');
      fs.writeFileSync(shortSi5, Buffer.alloc(20));
      expect(() => new ScidDatabase(shortSi5)).toThrow(/\.si5/);

      // Corrupt .sn5 (invalid name type 6)
      const badSnBase = path.join(dir, 'badsn');
      fs.writeFileSync(`${badSnBase}.si5`, Buffer.alloc(0));
      fs.writeFileSync(`${badSnBase}.sg5`, Buffer.alloc(0));
      fs.writeFileSync(`${badSnBase}.sn5`, Buffer.from([(3 << 3) | 6, 65, 66, 67]));
      expect(() => new ScidDatabase(`${badSnBase}.si5`)).toThrow('Χαλασμένο αρχείο ονομάτων (.sn5)');

      // Corrupt .sn5 (truncated varint)
      fs.writeFileSync(`${badSnBase}.sn5`, Buffer.from([0x80]));
      expect(() => new ScidDatabase(`${badSnBase}.si5`)).toThrow('Χαλασμένο αρχείο ονομάτων (.sn5)');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
