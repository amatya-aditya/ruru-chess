/**
 * Local EPUB -> digital PDF conversion (`epub2pdf.ts`), HTTP endpoint `POST /api/book/epub-to-pdf`,
 * IDPF/Adobe font de-obfuscation, HTML/CSS sanitization, disk cache, and smart start position (`resolveStartParse`).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildPrintableEpub, deobfuscateFont, epubToPdf } from '../src/server/books/epub2pdf.ts';
import { registerBooks } from '../src/server/books/import.ts';
import { readPdfBook } from '../src/server/books/pdf.ts';
import { resolveStartParse } from '../src/server/books/snip.ts';
import { grayPng } from '../src/server/books/vlm.ts';
import { Router } from '../src/server/http.ts';
import type { Library } from '../src/server/library.ts';

function makeZip(files: Array<[string, string | Buffer]>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of files) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const store = name === 'mimetype';
    const comp = store ? data : zlib.deflateRawSync(data);
    const nb = Buffer.from(name, 'utf8');
    const crc = zlib.crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x800, 6);
    lh.writeUInt16LE(store ? 0 : 8, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x800, 8);
    ch.writeUInt16LE(store ? 0 : 8, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nb.length, 28);
    ch.writeUInt32LE(offset, 42);
    locals.push(lh, nb, comp);
    central.push(ch, nb);
    offset += 30 + nb.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

function solidPng(w: number, h: number, val = 200): Buffer {
  return grayPng({ w, h, px: new Uint8Array(w * h).fill(val) });
}

function synthBoardPng(side = 240, margin = 20): Buffer {
  const w = side + margin * 2;
  const px = new Uint8Array(w * w).fill(255);
  const cell = side / 8;
  for (let y = margin - 2; y < margin + side + 2; y++) {
    for (let x = margin - 2; x < margin + side + 2; x++) {
      const inside = x >= margin && x < margin + side && y >= margin && y < margin + side;
      if (!inside) {
        px[y * w + x] = 0;
        continue;
      }
      const c = Math.floor((x - margin) / cell);
      const r = Math.floor((y - margin) / cell);
      if ((r + c) % 2 === 1 && (x + y) % 5 < 2) px[y * w + x] = 0;
    }
  }
  return grayPng({ w, h: w, px });
}

function makeTestEpub(opts: { chapters: string[]; css?: string; files?: Array<[string, string | Buffer]>; encryption?: string; uid?: string }): Buffer {
  const items = opts.chapters.map((_, i) => `<item id="c${i}" href="ch${i}.xhtml" media-type="application/xhtml+xml"/>`).join('\n');
  const spine = opts.chapters.map((_, i) => `<itemref idref="c${i}"/>`).join('');
  const uid = opts.uid ?? 'urn:uuid:12345678-1234-5678-9abc-def012345678';
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Synthetic Chess Study</dc:title>
    <dc:creator>Test Author</dc:creator>
    <dc:identifier id="bookid">${uid}</dc:identifier>
  </metadata>
  <manifest>
${items}
    <item id="css" href="style.css" media-type="text/css"/>
  </manifest>
  <spine>${spine}</spine>
</package>`;
  const entries: Array<[string, string | Buffer]> = [
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`],
    ['OEBPS/content.opf', opf],
    ['OEBPS/style.css', opts.css ?? '.main { font-weight: 700; }'],
    ...opts.chapters.map(
      (body, i) =>
        [
          `OEBPS/ch${i}.xhtml`,
          `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><link rel="stylesheet" href="style.css"/></head><body>${body}</body></html>`,
        ] as [string, string],
    ),
    ...(opts.encryption ? ([['META-INF/encryption.xml', opts.encryption]] as Array<[string, string]>) : []),
    ...(opts.files ?? []),
  ];
  return makeZip(entries);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-epub2pdf-test-'));
let server: http.Server;
let base: string;

beforeAll(async () => {
  const router = new Router();
  registerBooks(router, {} as unknown as Library);
  server = await router.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('epub2pdf: απολύμανση HTML/CSS, εικόνες, IDPF/Adobe font de-obfuscation', () => {
  it('αφαιρεί scripts/events/εξωτερικά URLs, κρατά κανονικά εξώφυλλα/διαγράμματα και ruru-fig μόνο σε figurines ≤ 48×48', () => {
    const epub = makeTestEpub({
      css: `
        @import url("https://evil.example/track.css");
        .main { font-weight: 700; background-image: url("https://evil.example/bg.png"); }
        .ok { background-image: url("img/fig.png"); }
      `,
      chapters: [
        `<div class="cover"><img src="img/cover.png" alt="Cover"/></div>`,
        `<h1>Chapter 1</h1>
         <script>alert(1)</script>
         <iframe src="https://evil.example"></iframe>
         <form action="https://evil.example"><input/></form>
         <p class="main" onclick="hack()">1.e4 e5 2.<img src="img/fig.png" onerror="hack()" alt=""/>f3 Nc6 3.Bb5</p>
         <p><a href="javascript:alert(1)">bad</a> <img src="https://evil.example/x.png"/></p>
         <figure><img src="img/diag.png" alt="Diagram 1"/></figure>`,
      ],
      files: [
        ['OEBPS/img/cover.png', solidPng(400, 600, 180)],
        ['OEBPS/img/diag.png', synthBoardPng()],
        ['OEBPS/img/fig.png', solidPng(16, 16, 40)],
      ],
    });
    const work = path.join(tmpDir, 'sanitize-work');
    fs.mkdirSync(work, { recursive: true });
    const { html } = buildPrintableEpub(epub, work);

    expect(html).not.toMatch(/<script|<iframe|<form|onclick=|onerror=|javascript:|evil\.example|@import/i);
    // regular cover image & diagram: NEVER class ruru-fig
    expect(html).toContain('src="assets/OEBPS/img/cover.png"');
    expect(html).not.toMatch(/cover\.png"[^>]*ruru-fig|ruru-fig"[^>]*cover\.png/);
    expect(html).toContain('src="assets/OEBPS/img/diag.png"');
    expect(html).not.toMatch(/diag\.png"[^>]*ruru-fig|ruru-fig"[^>]*diag\.png/);
    // small inline 16x16 figurine: gets class="ruru-fig"
    expect(html).toMatch(/<img[^>]*assets\/OEBPS\/img\/fig\.png[^>]*ruru-fig|<img[^>]*ruru-fig[^>]*assets\/OEBPS\/img\/fig\.png/);
    // break-inside: avoid for diagrams + A5 pagination
    expect(html).toContain('@page { size: 148mm 210mm;');
    expect(html).toContain('break-inside: avoid');
    expect(html).toContain('class="ruru-epub-ch"');
  });

  it('απο-αποκρύπτει γραμματοσειρές με IDPF (1040 B SHA-1) και Adobe (1024 B UUID)', () => {
    const plain = Buffer.alloc(1200);
    for (let i = 0; i < plain.length; i++) plain[i] = (i * 37) & 0xff;

    // IDPF
    const idpfId = 'urn:isbn:0000000000001';
    const sha = crypto.createHash('sha1').update(idpfId).digest();
    const idpfEnc = Buffer.from(plain);
    for (let i = 0; i < 1040; i++) idpfEnc[i] ^= sha[i % sha.length];
    expect(deobfuscateFont(idpfEnc, 'idpf', idpfId).equals(plain)).toBe(true);

    // Adobe
    const uuid = 'urn:uuid:01234567-89ab-cdef-0123-456789abcdef';
    const key = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');
    const adobeEnc = Buffer.from(plain);
    for (let i = 0; i < 1024; i++) adobeEnc[i] ^= key[i % 16];
    expect(deobfuscateFont(adobeEnc, 'adobe', uuid).equals(plain)).toBe(true);
  });

  it('απορρίπτει DRM, μετατρέπει multi-chapter EPUB σε έγκυρο PDF (>1 σελίδες, κείμενο) και πετυχαίνει disk cache hit', async () => {
    const drmEpub = makeTestEpub({
      chapters: ['<p>Locked</p>'],
      encryption: `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><EncryptedData><CipherData><CipherReference URI="OEBPS/ch0.xhtml"/></CipherData></EncryptedData></encryption>`,
    });
    const drmPath = path.join(tmpDir, 'drm.epub');
    fs.writeFileSync(drmPath, drmEpub);
    await expect(epubToPdf(drmPath, { cacheDir: path.join(tmpDir, 'cache') })).rejects.toThrow(/DRM/);

    const bookEpub = makeTestEpub({
      chapters: [
        `<h1>Chapter 1: Open Games</h1><p class="main">1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6</p><figure><img src="img/d1.png" alt="Diagram 1"/></figure>`,
        `<h1>Chapter 2: Closed Games</h1><p class="main">1.d4 d5 2.c4 e6 3.Nc3 Nf6</p>`,
        `<h1>Chapter 3: Endings</h1><p class="main">1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6</p>`,
      ],
      files: [['OEBPS/img/d1.png', synthBoardPng()]],
    });
    const epubPath = path.join(tmpDir, 'study.epub');
    const cacheDir = path.join(tmpDir, 'cache');
    fs.writeFileSync(epubPath, bookEpub);

    const first = await epubToPdf(epubPath, { cacheDir });
    expect(first.cached).toBe(false);
    const pdfBytes = fs.readFileSync(first.pdfPath);
    expect(pdfBytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');

    // the generated PDF is readable by readPdfBook (>1 pages, real move text)
    const parsed = await readPdfBook(first.pdfPath, { images: false });
    expect(parsed.pages).toBeGreaterThanOrEqual(3);
    const fullText = parsed.paragraphs.map((p) => p.text).join(' ');
    expect(fullText).toContain('1.e4 e5 2.Nf3 Nc6 3.Bb5');
    expect(fullText).toContain('1.d4 d5 2.c4 e6');

    // 2nd open: cache hit
    const second = await epubToPdf(epubPath, { cacheDir });
    expect(second.cached).toBe(true);
    expect(second.pdfPath).toBe(first.pdfPath);
  }, 60_000);

  it('POST /api/book/epub-to-pdf: επιστρέφει PDF, απορρίπτει λάθος τύπο / DRM', async () => {
    const badType = await fetch(`${base}/api/book/epub-to-pdf?name=x.epub`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'hi',
    });
    expect(badType.status).toBe(415);

    const drmEpub = makeTestEpub({
      chapters: ['<p>Locked</p>'],
      encryption: `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><EncryptedData><CipherData><CipherReference URI="OEBPS/ch0.xhtml"/></CipherData></EncryptedData></encryption>`,
    });
    const drmRes = await fetch(`${base}/api/book/epub-to-pdf?name=drm.epub`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/epub+zip' },
      body: new Uint8Array(drmEpub),
    });
    expect(drmRes.status).toBe(400);
    expect(((await drmRes.json()) as { error: string }).error).toMatch(/DRM/);

    const okEpub = makeTestEpub({
      chapters: ['<h1>Part 1</h1><p class="main">1.e4 e5 2.Nf3 Nc6</p>', '<h1>Part 2</h1><p class="main">1.d4 d5 2.c4</p>'],
    });
    const res = await fetch(`${base}/api/book/epub-to-pdf?name=ok.epub`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/epub+zip' },
      body: new Uint8Array(okEpub),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    const buf = Buffer.from(await res.arrayBuffer());
    expect(buf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  }, 60_000);
});

describe('resolveStartParse: έξυπνη αρχική θέση (auto / board / start)', () => {
  const para = (text: string, diagram?: { placement: string; turn: 'w' | 'b' | null; label: string | null; caption: string }) => ({
    page: 1,
    indent: 0,
    heading: false,
    caption: false,
    runs: text ? [{ text, main: true }] : [],
    text,
    ...(diagram ? { diagram } : {}),
  });

  it('auto: μέση παρτίδας → usedBoard: true, από 1.d4 → usedBoard: false, δικό του διάγραμμα → usedBoard: false', () => {
    const midFen = 'r1bq1rk1/ppp1bppp/2np1n2/4p3/4P3/2NP4/PPP1BPPP/R1BQNRK1 w - - 0 14';
    const rMid = resolveStartParse([para('14.f4 exf4 15.Bxf4')], null, { title: 'T', author: '', startFen: midFen, startMode: 'auto' });
    expect(rMid.usedBoard).toBe(true);
    expect(rMid.score.plies).toBe(3);

    const rOpen = resolveStartParse([para('1.d4 d5 2.c4 e6')], null, { title: 'T', author: '', startFen: midFen, startMode: 'auto' });
    expect(rOpen.usedBoard).toBe(false);
    expect(rOpen.res.pgn).not.toContain('[FEN ');
    expect(rOpen.res.pgn.replace(/\s+/g, ' ')).toContain('1. d4 d5 2. c4 e6');

    const ownDiag = { placement: '6k1/5ppp/8/8/8/8/5PPP/3R2K1', turn: 'w' as const, label: '1', caption: '' };
    const rDiag = resolveStartParse([para('', ownDiag), para('1.Rd8#')], null, { title: 'T', author: '', startFen: midFen, startMode: 'auto' });
    expect(rDiag.usedBoard).toBe(false);
    expect(rDiag.res.pgn).toContain('Rd8#');

    const rStart = resolveStartParse([para('14.f4 exf4')], null, { title: 'T', author: '', startFen: midFen, startMode: 'start' });
    expect(rStart.usedBoard).toBe(false);
    expect(rStart.score.plies).toBe(0);

    const rBoard = resolveStartParse([para('14.f4 exf4')], null, { title: 'T', author: '', startFen: midFen, startMode: 'board' });
    expect(rBoard.usedBoard).toBe(true);
    expect(rBoard.score.plies).toBe(2);
  });
});
