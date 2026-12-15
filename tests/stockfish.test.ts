/**
 * Stockfish download per OS: asset selection (win32 / linux / darwin x x64 / arm64 / riscv64 matrix, for
 * SF 19 "universal" and older releases), real extraction of small .tar.gz / .tar archives, and locating the
 * binary without picking up README / license / manpage. Local only, no network.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { extractArchive, findStockfishBinary, stockfishAssets } from '../src/server/downloads.ts';

/** Release assets for sf_19 (GitHub, 9/2026). */
const SF19 = [
  'stockfish-android-arm64-universal.tar.gz',
  'stockfish-android-armv7-neon.tar.gz',
  'stockfish-linux-arm64-universal.tar.gz',
  'stockfish-linux-riscv64-universal.tar.gz',
  'stockfish-linux-x86-64-universal.tar.gz',
  'stockfish-macos-universal.tar.gz',
  'stockfish-windows-arm64-universal.zip',
  'stockfish-windows-x86-64-universal.zip',
];

/** Older release with one archive per instruction set (like up to SF 17.1). */
const OLD = [
  'stockfish-android-armv8.tar',
  'stockfish-macos-m1-apple-silicon.tar',
  'stockfish-macos-x86-64-avx2.tar',
  'stockfish-macos-x86-64-bmi2.tar',
  'stockfish-macos-x86-64-sse41-popcnt.tar',
  'stockfish-macos-x86-64.tar',
  'stockfish-ubuntu-x86-64-avx2.tar',
  'stockfish-ubuntu-x86-64-avx512.tar',
  'stockfish-ubuntu-x86-64-bmi2.tar',
  'stockfish-ubuntu-x86-64-sse41-popcnt.tar',
  'stockfish-ubuntu-x86-64-vnni512.tar',
  'stockfish-ubuntu-x86-64.tar',
  'stockfish-windows-x86-64-avx2.zip',
  'stockfish-windows-x86-64-avx512.zip',
  'stockfish-windows-x86-64-bmi2.zip',
  'stockfish-windows-x86-64-sse41-popcnt.zip',
  'stockfish-windows-x86-64.zip',
];

describe('επιλογή αρχείου Stockfish ανά λειτουργικό και αρχιτεκτονική', () => {
  it('SF 19: η «universal» του σωστού λειτουργικού', () => {
    expect(stockfishAssets(SF19, 'win32', 'x64')).toEqual(['stockfish-windows-x86-64-universal.zip']);
    // Windows on ARM: native build first, then x64 (emulated)
    expect(stockfishAssets(SF19, 'win32', 'arm64')).toEqual(['stockfish-windows-arm64-universal.zip', 'stockfish-windows-x86-64-universal.zip']);
    expect(stockfishAssets(SF19, 'linux', 'x64')).toEqual(['stockfish-linux-x86-64-universal.tar.gz']);
    expect(stockfishAssets(SF19, 'linux', 'arm64')).toEqual(['stockfish-linux-arm64-universal.tar.gz']);
    expect(stockfishAssets(SF19, 'linux', 'riscv64')).toEqual(['stockfish-linux-riscv64-universal.tar.gz']);
    expect(stockfishAssets(SF19, 'darwin', 'arm64')).toEqual(['stockfish-macos-universal.tar.gz']);
    expect(stockfishAssets(SF19, 'darwin', 'x64')).toEqual(['stockfish-macos-universal.tar.gz']);
  });

  it('συνδυασμοί χωρίς αρχείο: κενή λίστα (όχι λάθος αρχείο άλλου λειτουργικού)', () => {
    expect(stockfishAssets(SF19, 'win32', 'riscv64')).toEqual([]);
    expect(stockfishAssets(SF19, 'darwin', 'riscv64')).toEqual([]);
    expect(stockfishAssets(SF19, 'freebsd', 'x64')).toEqual([]);
    expect(stockfishAssets(SF19, 'linux', 'ia32')).toEqual([]);
  });

  it('παλαιότερες εκδόσεις: BMI2 → AVX2 → SSE4.1 → απλή (ποτέ AVX-512 / VNNI)', () => {
    expect(stockfishAssets(OLD, 'win32', 'x64')).toEqual(['stockfish-windows-x86-64-bmi2.zip', 'stockfish-windows-x86-64-avx2.zip', 'stockfish-windows-x86-64-sse41-popcnt.zip', 'stockfish-windows-x86-64.zip']);
    expect(stockfishAssets(OLD, 'linux', 'x64')).toEqual(['stockfish-ubuntu-x86-64-bmi2.tar', 'stockfish-ubuntu-x86-64-avx2.tar', 'stockfish-ubuntu-x86-64-sse41-popcnt.tar', 'stockfish-ubuntu-x86-64.tar']);
    expect(stockfishAssets(OLD, 'darwin', 'x64')).toEqual(['stockfish-macos-x86-64-bmi2.tar', 'stockfish-macos-x86-64-avx2.tar', 'stockfish-macos-x86-64-sse41-popcnt.tar', 'stockfish-macos-x86-64.tar']);
    expect(stockfishAssets(OLD, 'darwin', 'arm64')).toEqual(['stockfish-macos-m1-apple-silicon.tar']);
    // Windows on ARM without an ARM build: x64 builds, in the same order
    expect(stockfishAssets(OLD, 'win32', 'arm64')).toEqual(stockfishAssets(OLD, 'win32', 'x64'));
    expect(stockfishAssets(OLD, 'linux', 'arm64')).toEqual([]);
  });

  it('Windows σε ARM: arm64-universal → armv8-dotprod → armv8 → x64', () => {
    const names = ['stockfish-windows-x86-64-avx2.zip', 'stockfish-windows-armv8.zip', 'stockfish-windows-armv8-dotprod.zip', 'stockfish-windows-arm64-universal.zip'];
    expect(stockfishAssets(names, 'win32', 'arm64')).toEqual(['stockfish-windows-arm64-universal.zip', 'stockfish-windows-armv8-dotprod.zip', 'stockfish-windows-armv8.zip', 'stockfish-windows-x86-64-avx2.zip']);
  });

  it('η «universal» προηγείται όταν υπάρχουν και τα παλιά ονόματα', () => {
    expect(stockfishAssets([...OLD, ...SF19], 'linux', 'x64')[0]).toBe('stockfish-linux-x86-64-universal.tar.gz');
    expect(stockfishAssets([...OLD, ...SF19], 'darwin', 'arm64')).toEqual(['stockfish-macos-universal.tar.gz', 'stockfish-macos-m1-apple-silicon.tar']);
  });
});

// ---------------------------------------------------------------------------
// Real decompression: small tar archives built inline (ustar), matching Stockfish releases

/** A ustar tar archive from files with path and permissions. */
function tarOf(files: Array<{ name: string; data: string; mode?: number }>): Buffer {
  const parts: Buffer[] = [];
  for (const f of files) {
    const data = Buffer.from(f.data);
    const h = Buffer.alloc(512);
    h.write(f.name, 0, 100, 'utf8');
    h.write(`${(f.mode ?? 0o644).toString(8).padStart(7, '0')}\0`, 100, 8, 'ascii');
    h.write('0000000\0', 108, 8, 'ascii');
    h.write('0000000\0', 116, 8, 'ascii');
    h.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
    h.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\0`, 136, 12, 'ascii');
    h.write('        ', 148, 8, 'ascii');
    h.write('0', 156, 1, 'ascii');
    h.write('ustar\0', 257, 6, 'ascii');
    h.write('00', 263, 2, 'ascii');
    let sum = 0;
    for (const b of h) sum += b;
    h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
    parts.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-sf-archive-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

/** Text files are placed first (and alphabetically before the executable) so a naive lookup would pick them up. */
const docs = (dir: string) => [
  { name: `${dir}/Copying.txt`, data: 'GPL' },
  { name: `${dir}/README.md`, data: '# Stockfish' },
  { name: `${dir}/stockfish-notes.md`, data: 'notes' },
  { name: `${dir}/stockfish.1`, data: '.TH STOCKFISH 1' },
  { name: `${dir}/stockfish.nnue`, data: 'net' },
  { name: `${dir}/src/stockfish.h`, data: '// header' },
  { name: `${dir}/scripts/stockfish.sh`, data: '#!/bin/sh' },
];

describe('αποσυμπίεση και εύρεση του εκτελέσιμου', () => {
  it('.tar.gz (SF 19 Linux): το εκτελέσιμο με το όνομα του αρχείου', () => {
    const archive = path.join(work, 'stockfish-linux-x86-64-universal.tar.gz');
    fs.writeFileSync(archive, zlib.gzipSync(tarOf([...docs('stockfish'), { name: 'stockfish/stockfish-linux-x86-64-universal', data: '\x7fELF', mode: 0o755 }])));
    const out = path.join(work, 'tgz');
    extractArchive(archive, out);
    expect(fs.readFileSync(path.join(out, 'stockfish', 'README.md'), 'utf8')).toBe('# Stockfish');
    expect(findStockfishBinary(out, path.basename(archive), 'linux')).toBe(path.join(out, 'stockfish', 'stockfish-linux-x86-64-universal'));
  });

  it('.tar (παλιό Linux): το εκτελέσιμο με το όνομα του αρχείου', () => {
    const archive = path.join(work, 'stockfish-ubuntu-x86-64-avx2.tar');
    fs.writeFileSync(archive, tarOf([...docs('stockfish'), { name: 'stockfish/stockfish-ubuntu-x86-64-avx2', data: '\x7fELF', mode: 0o755 }]));
    const out = path.join(work, 'tar');
    extractArchive(archive, out);
    expect(findStockfishBinary(out, path.basename(archive), 'linux')).toBe(path.join(out, 'stockfish', 'stockfish-ubuntu-x86-64-avx2'));
  });

  it('άλλο όνομα μέσα στο αρχείο: σκέτο «stockfish», αλλιώς stockfish-… που δεν είναι κείμενο / κώδικας / δεδομένα', () => {
    const a = path.join(work, 'plain', 'stockfish-macos-universal.tar.gz');
    fs.mkdirSync(path.dirname(a), { recursive: true });
    fs.writeFileSync(a, zlib.gzipSync(tarOf([...docs('sf'), { name: 'sf/stockfish', data: 'bin', mode: 0o755 }])));
    extractArchive(a, path.join(work, 'plain', 'out'));
    expect(findStockfishBinary(path.join(work, 'plain', 'out'), 'stockfish-macos-universal.tar.gz', 'darwin')).toBe(path.join(work, 'plain', 'out', 'sf', 'stockfish'));

    const b = path.join(work, 'other', 'stockfish-ubuntu-x86-64.tar');
    fs.mkdirSync(path.dirname(b), { recursive: true });
    fs.writeFileSync(b, tarOf([...docs('sf'), { name: 'sf/stockfish_17_x64', data: 'bin', mode: 0o755 }]));
    extractArchive(b, path.join(work, 'other', 'out'));
    expect(findStockfishBinary(path.join(work, 'other', 'out'), 'stockfish-ubuntu-x86-64.tar', 'linux')).toBe(path.join(work, 'other', 'out', 'sf', 'stockfish_17_x64'));
  });

  it('μόνο κείμενα / manpage / κώδικας: κανένα εκτελέσιμο', () => {
    const c = path.join(work, 'docs', 'stockfish-ubuntu-x86-64.tar');
    fs.mkdirSync(path.dirname(c), { recursive: true });
    fs.writeFileSync(c, tarOf(docs('sf')));
    extractArchive(c, path.join(work, 'docs', 'out'));
    expect(findStockfishBinary(path.join(work, 'docs', 'out'), 'stockfish-ubuntu-x86-64.tar', 'linux')).toBeNull();
  });

  it('Windows: το .exe με το όνομα του αρχείου, αλλιώς όποιο stockfish*.exe', () => {
    const d = path.join(work, 'win', 'stockfish');
    fs.mkdirSync(d, { recursive: true });
    for (const f of ['Copying.txt', 'README.md', 'stockfish.1', 'stockfish-windows-x86-64-universal.exe']) fs.writeFileSync(path.join(d, f), 'x');
    expect(findStockfishBinary(path.join(work, 'win'), 'stockfish-windows-x86-64-universal.zip', 'win32')).toBe(path.join(d, 'stockfish-windows-x86-64-universal.exe'));
    expect(findStockfishBinary(path.join(work, 'win'), 'stockfish-windows-x86-64-avx2.zip', 'win32')).toBe(path.join(d, 'stockfish-windows-x86-64-universal.exe'));
    expect(findStockfishBinary(path.join(work, 'win'), 'stockfish-linux-x86-64-universal.tar.gz', 'linux')).toBeNull();
  });

  it('άγνωστη μορφή αρχείου: σφάλμα', () => {
    expect(() => extractArchive(path.join(work, 'stockfish.rar'), path.join(work, 'rar'))).toThrow(/Άγνωστη μορφή/);
  });
});
