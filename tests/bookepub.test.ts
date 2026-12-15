/** Book to database from EPUB: ZIP, package, DRM, CSS, pieces (Unicode and images), diagram images, security. */
import fs from 'node:fs';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DIGITAL_FIG_BASE, parseBook } from '../src/core/bookparse.ts';
import { altPiece, decodeEntities, frameBox, parseCss, readEpubBook, safeZipName, Zip, ZIP_LIMITS } from '../src/server/books/epub.ts';
import { decodeImage, decodePng, imageSize } from '../src/server/books/imgdecode.ts';
import { registerBooks } from '../src/server/books/import.ts';
import { Router } from '../src/server/http.ts';
import type { Library } from '../src/server/library.ts';
import { grayPng } from '../src/server/books/vlm.ts';
import type { Gray } from '../src/server/books/vision.ts';

// ---------------------------------------------------------------------------
// Synthetic EPUBs

/** ZIP with files in order (`mimetype` stored uncompressed, others deflated). */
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

const xhtml = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Κεφάλαιο</title>` +
  `<link rel="stylesheet" type="text/css" href="style.css"/></head>\n<body>\n${body}\n</body></html>`;

interface EpubSpec {
  /** chapters (XHTML body), in manifest order */
  chapters: string[];
  css?: string;
  /** spine reading order (indices into `chapters`); default: as-is */
  spine?: number[];
  /** extra files (path inside ZIP) */
  files?: Array<[string, string | Buffer]>;
  /** extra manifest lines */
  manifest?: string;
  /** extra itemref in the spine */
  spineExtra?: string;
  encryption?: string;
}

function makeEpub(o: EpubSpec): Buffer {
  const items = o.chapters.map((_, i) => `<item id="c${i}" href="ch${i}.xhtml" media-type="application/xhtml+xml"/>`).join('\n');
  const spine = (o.spine ?? o.chapters.map((_, i) => i)).map((i) => `<itemref idref="c${i}"/>`).join('');
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:title>Δοκιμαστικό &amp; βιβλίο</dc:title>
    <dc:creator opf:role="edt">Επιμελητής Δοκιμής</dc:creator>
    <dc:creator opf:role="aut">Συγγραφέας Δοκιμής</dc:creator>
    <dc:date>2015-03-01T00:00:00+00:00</dc:date>
  </metadata>
  <manifest>
${items}
    <item id="css" href="style.css" media-type="text/css"/>
${o.manifest ?? ''}
  </manifest>
  <spine>${spine}${o.spineExtra ?? ''}</spine>
</package>`;
  return makeZip([
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`],
    ...(o.encryption ? ([['META-INF/encryption.xml', o.encryption]] as Array<[string, string]>) : []),
    ['OEBPS/content.opf', opf],
    ['OEBPS/style.css', o.css ?? ''],
    ...o.chapters.map((c, i) => [`OEBPS/ch${i}.xhtml`, xhtml(c)] as [string, string]),
    ...(o.files ?? []),
  ]);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-epub-test-'));
let n = 0;
/** Write the EPUB to a temp file and read it (without the diagram package, for deterministic results). */
function read(epub: Buffer, opts: Parameters<typeof readEpubBook>[1] = {}) {
  const f = path.join(tmp, `b${n++}.epub`);
  fs.writeFileSync(f, epub);
  return readEpubBook(f, { diagramNet: null, ...opts });
}

/** Small PNG image (piece glyph): one pattern per "piece", so each file differs. */
function glyph(seed: number): Buffer {
  const px = new Uint8Array(12 * 12).fill(255);
  for (let i = 0; i < px.length; i++) if ((i * (seed + 3)) % 7 < 3) px[i] = 0;
  return grayPng({ w: 12, h: 12, px });
}

/** Diagram: framed board, hatched dark squares, "pieces" (circles), and coordinates. */
function diagram(pieces: Record<string, 'w' | 'b'>, side = 320, margin = 24): Gray {
  const w = side + margin * 2;
  const h = side + margin * 2;
  const px = new Uint8Array(w * h).fill(255);
  const set = (x: number, y: number, v = 0) => {
    if (x >= 0 && y >= 0 && x < w && y < h) px[y * w + x] = v;
  };
  const cell = side / 8;
  const x0 = margin;
  const y0 = margin;
  for (let y = y0 - 3; y < y0 + side + 3; y++)
    for (let x = x0 - 3; x < x0 + side + 3; x++) {
      const inside = x >= x0 && x < x0 + side && y >= y0 && y < y0 + side;
      if (!inside) {
        set(x, y);
        continue;
      }
      const c = Math.floor((x - x0) / cell);
      const r = Math.floor((y - y0) / cell);
      if ((r + c) % 2 === 1 && (x + y) % 6 < 2) set(x, y);
    }
  for (const [sq, color] of Object.entries(pieces)) {
    const cx = x0 + (sq.charCodeAt(0) - 97 + 0.5) * cell;
    const cy = y0 + (8 - Number(sq[1]) + 0.5) * cell;
    for (let y = Math.floor(cy - cell / 2); y < cy + cell / 2; y++)
      for (let x = Math.floor(cx - cell / 2); x < cx + cell / 2; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < cell * 0.4) set(x, y, 255);
        if (color === 'b' ? d < cell * 0.3 : Math.abs(d - cell * 0.28) < 2) set(x, y);
      }
  }
  // "coordinates": small marks just outside the frame (left and bottom), like in scanned diagrams
  for (let k = 0; k < 8; k++)
    for (let d = 0; d < 6; d++) {
      set(x0 - 10 + (d % 3), y0 + k * cell + cell / 2 + Math.floor(d / 3));
      set(x0 + k * cell + cell / 2 + (d % 3), y0 + side + 6 + Math.floor(d / 3));
    }
  return { w, h, px };
}

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

// ---------------------------------------------------------------------------

describe('EPUB: πακέτο, κείμενο και κύρια γραμμή', () => {
  const css = `
    .main { font-weight: 700; }
    span.mv { font-weight: bold }
    .chap { font-size: 160%; }
    .titlepage p.center { font-size: 1.3em; }
    p.center { text-align: center; font-size: 0.85em }
    .med { font-weight: 500 }
  `;
  const book = makeEpub({
    css,
    chapters: [
      `<p class="chap">Chapter 1 &ndash; Open Games</p>
       <p class="main">1.e4 e5 2.&#x2658;f3 &#9822;c6 3.♗b5</p>
       <p>A) 3.♗c4 ♗c5 4.c3 ♘f6 This is the Italian&hellip; White will continue with 0-0 and d4.</p>
       <p>B) 3.♘c3 ♘f6 is the Four Knights&nbsp;&ndash; a quiet and solid choice for both sides.</p>
       <p><span class="mv">3...a6</span> The main line, <span class="med">not bold</span>.</p>`,
      `<div class="titlepage"><p class="center">Δοκιμή</p></div><p class="center">Στο κέντρο</p>`,
    ],
    // reading order from the spine, not from the manifest
    spine: [1, 0],
  });

  it('τίτλος, συγγραφέας (ο ρόλος «aut»), έτος και σειρά του spine', async () => {
    const b = await read(book);
    expect(b.title).toBe('Δοκιμαστικό & βιβλίο');
    expect(b.author).toBe('Συγγραφέας Δοκιμής');
    expect(b.year).toBe(2015);
    expect(b.paragraphs[0].text).toBe('Δοκιμή');
    expect(b.paragraphs[2].text).toBe('Chapter 1 – Open Games');
  });

  it('έντονα από κλάσεις CSS, επικεφαλίδα από το μέγεθος, entities και κενά', async () => {
    const b = await read(book);
    const [title, main, , b2, last] = b.paragraphs.slice(2);
    expect(title.heading).toBe(true);
    expect(main.runs).toEqual([{ text: '1.e4 e5 2.♘f3 ♞c6 3.♗b5', main: true }]);
    expect(b2.text).toBe('B) 3.♘c3 ♘f6 is the Four Knights – a quiet and solid choice for both sides.');
    expect(last.runs[0]).toEqual({ text: '3...a6', main: true });
    // (font-weight 500: not bold)
    expect(last.runs.slice(1).every((r) => !r.main)).toBe(true);
    // (the ".titlepage p.center" rule applies only inside .titlepage: outside it the text is centered, not a heading)
    expect(b.paragraphs[0].heading).toBe(true);
    expect(b.paragraphs[1]).toMatchObject({ text: 'Στο κέντρο', heading: false, centered: true });
  });

  it('ο αναλυτής βγάζει την ίδια παρτίδα με το PDF', async () => {
    const b = await read(book);
    const res = parseBook(b.paragraphs, { title: b.title, author: b.author });
    const pgn = res.pgn.replace(/\s+/g, ' ');
    expect(pgn).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5 (3. Bc4 Bc5 4. c3 Nf6');
    expect(pgn).toContain('3... a6');
  });

  it('«1&nbsp;&nbsp; d4»: ένα κενό, και <br> ως αρχή γραμμής', async () => {
    const b = await read(makeEpub({ chapters: [`<h2>Game 3<br/><b>White – Black</b><br/>Place 1929</h2><p><b>1&nbsp;&nbsp;&nbsp; d4</b>&#160;&#160;  d5</p>`] }));
    const [h, p] = b.paragraphs;
    expect(h.heading).toBe(true);
    expect(h.text).toBe('Game 3 White – Black Place 1929');
    expect(h.lineStarts).toEqual([7, 21]);
    expect(p.text).toBe('1 d4 d5');
  });

  it('σημάδια σελίδων του έντυπου, και υποσημειώσεις έξω από τις κινήσεις', async () => {
    const b = await read(makeEpub({ chapters: [`<p><a id="page_68"/>Text</p><p><b>1.Nf3<sup><a href="#n1">1</a></sup> d5</b></p><p><span epub:type="pagebreak" title="69"/>More</p>`] }));
    expect(b.paragraphs.map((p) => [p.page, p.text])).toEqual([
      [68, 'Text'],
      [68, '1.Nf3 d5'],
      [69, 'More'],
    ]);
  });

  it('γερμανικό XHTML (lang="de"): Sf3, Dd1-e2 → Nf3, Qd1-e2, και γράμμα σε άλλο κομμάτι (συνεισφορά R. L.)', async () => {
    const body = '<p>Die Dame und das System.</p><p><b>1.e2-e4 e7-e5 2.Sg1-f3 Sb8-c6 3.D</b>d1-e2 Sg8-f6 e8=D</p>';
    const de = `<?xml version="1.0" encoding="UTF-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="de-DE" lang="de-DE"><head><title>Partie</title></head><body>${body}</body></html>`;
    const b = await read(makeEpub({ chapters: [], files: [['OEBPS/de.xhtml', de]], manifest: '<item id="de" href="de.xhtml" media-type="application/xhtml+xml"/>', spineExtra: '<itemref idref="de"/>' }));
    expect(b.paragraphs.map((p) => p.text)).toEqual(['Die Dame und das System.', '1.e2-e4 e7-e5 2.Ng1-f3 Nb8-c6 3.Qd1-e2 Ng8-f6 e8=Q']);
    expect(b.paragraphs[1].runs.map((r) => r.text).join('')).toBe(b.paragraphs[1].text);
    // without lang="de" the letters remain as-is
    const en = await read(makeEpub({ chapters: [body] }));
    expect(en.paragraphs[1].text).toBe('1.e2-e4 e7-e5 2.Sg1-f3 Sb8-c6 3.Dd1-e2 Sg8-f6 e8=D');
  });
});

describe('EPUB: σύμβολα κομματιών', () => {
  it('το alt μιας εικόνας-συμβόλου', () => {
    expect(altPiece('N')).toBe('N');
    expect(altPiece('♘')).toBe('♘');
    expect(altPiece('White Knight')).toBe('N');
    expect(altPiece('pawn')).toBe('');
    expect(altPiece('ίππος')).toBe('N');
    expect(altPiece('images/fig-7-1.jpg')).toBeNull();
  });

  it('εικόνες χωρίς alt: ένας χαρακτήρας ανά εικόνα, και ο αναλυτής μαθαίνει το κομμάτι από τις κινήσεις', async () => {
    const N = '<img class="fig" alt="images/f1.jpg" src="n.png"/>';
    const B = '<img class="fig" alt="images/f2.jpg" src="b.png"/>';
    const book = makeEpub({
      chapters: [
        `<h2>Game 1</h2>
         <p class="m"><b>1.e4 e5 2.</b>${N} <b>f3</b> ${N}<b> c6 3.${B} b5 a6 4.${B} a4 ${N} f6 5.0-0 ${B} e7 6.d3 b5 7.${B} b3 d6 8.c3 0-0 9.h3 ${N} b8 10.d4 ${N} bd7</b></p>
         <p>The knight on ${N} d7 is solid; an arrow <img alt="" src="arrow.png"/> means nothing.</p>`,
      ],
      manifest: ['n', 'b', 'arrow'].map((k) => `<item id="i${k}" href="${k}.png" media-type="image/png"/>`).join('\n'),
      files: [
        ['OEBPS/n.png', glyph(1)],
        ['OEBPS/b.png', glyph(2)],
        ['OEBPS/arrow.png', glyph(4)],
      ],
    });
    const b = await read(book);
    const fig = (k: number) => String.fromCharCode(DIGITAL_FIG_BASE + k);
    // (glyph outside the move's bold tag: inherits its bold weight; the space after the glyph is stripped)
    expect(b.paragraphs[1].runs).toEqual([{ text: `1.e4 e5 2.${fig(0)}f3 ${fig(0)}c6 3.${fig(1)}b5 a6 4.${fig(1)}a4 ${fig(0)}f6 5.0-0 ${fig(1)}e7 6.d3 b5 7.${fig(1)}b3 d6 8.c3 0-0 9.h3 ${fig(0)}b8 10.d4 ${fig(0)}bd7`, main: true }]);
    // (the arrow is not before a square: stripped)
    expect(b.paragraphs[2].text).toBe(`The knight on ${fig(0)}d7 is solid; an arrow means nothing.`);
    const pgn = parseBook(b.paragraphs, { title: b.title, author: b.author }).pgn.replace(/\s+/g, ' ');
    // (knight and bishop: learned from moves where only one piece is legal, Nc6, Nbd7, Bb5, Ba4, Bb3)
    expect(pgn).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. d3 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7');
    // (in the comment: the piece learned by the book parser, not the internal character)
    expect(pgn).toContain('The knight on Nd7 is solid');
  });

  it('γραμματοσειρά figurine: τα σύμβολα σε άλλες θέσεις γίνονται χαρακτήρες προς εκμάθηση, τα γράμματα μένουν', async () => {
    const b = await read(makeEpub({ css: '.f { font-family: "Figurine Test Sans", serif }', chapters: [`<p><b>1.e4 e5 2.<span class="f">N</span>f3 <span class="f">&#xF04E;</span>c6</b></p>`] }));
    expect(b.paragraphs[0].text).toBe(`1.e4 e5 2.Nf3 ${String.fromCharCode(DIGITAL_FIG_BASE)}c6`);
  });
});

describe('EPUB: διαγράμματα-εικόνες', () => {
  const pieces = { e1: 'w', e8: 'b', d4: 'w', c5: 'b', h7: 'b', a2: 'w' } as const;

  it('το πλαίσιο της σκακιέρας, χωρίς τις συντεταγμένες γύρω της', () => {
    const img = diagram(pieces);
    const f = frameBox(img);
    expect(f).not.toBeNull();
    const [x0, y0, x1, y1] = f!;
    expect(Math.abs(x0 - 21)).toBeLessThanOrEqual(1);
    expect(Math.abs(y0 - 21)).toBeLessThanOrEqual(1);
    expect(Math.abs(x1 - 347)).toBeLessThanOrEqual(1);
    expect(Math.abs(y1 - 347)).toBeLessThanOrEqual(1);
  });

  it('η εικόνα γίνεται διάγραμμα με θέση, και η λεζάντα δίνει τη σειρά', async () => {
    const book = makeEpub({
      css: '.caption { text-align: center } .bold { font-weight: bold }',
      chapters: [
        `<h2>Exercises</h2>
         <div class="image"><p class="image"><img alt="images" src="d1.png"/></p><p class="caption"><b>White to move</b></p></div>
         <p>Text after the diagram.</p>
         <div><img alt="photo" src="photo.png"/></div>`,
      ],
      manifest: '<item id="d1" href="d1.png" media-type="image/png"/><item id="ph" href="photo.png" media-type="image/png"/>',
      files: [
        ['OEBPS/d1.png', grayPng(diagram(pieces))],
        ['OEBPS/photo.png', grayPng({ w: 200, h: 200, px: new Uint8Array(200 * 200).fill(200) })],
      ],
    });
    const b = await read(book);
    expect(b.boards?.boards).toHaveLength(1);
    const d = b.paragraphs.find((p) => p.diagram);
    expect(d?.diagram).toMatchObject({ id: 0, turn: 'w', caption: 'White to move' });
    // (kings in place: one per color)
    expect(d?.diagram?.placement.split('/')).toHaveLength(8);
    // (the caption was stripped from the text; the photo was not turned into a diagram)
    expect(b.paragraphs.map((p) => p.text)).toEqual(['Exercises', '', 'Text after the diagram.']);
  });

  it('χωρίς ανάγνωση εικόνων (images: false): καμία παράγραφος-διάγραμμα', async () => {
    const book = makeEpub({ chapters: ['<p><img src="d1.png" alt=""/></p><p>x</p>'], files: [['OEBPS/d1.png', grayPng(diagram(pieces))]] });
    const b = await read(book, { images: false });
    expect(b.paragraphs.map((p) => p.text)).toEqual(['x']);
  });
});

describe('EPUB: εικόνες PNG και JPEG', () => {
  it('PNG σε γκρι (και οι διαστάσεις χωρίς αποκωδικοποίηση)', () => {
    const png = grayPng({ w: 3, h: 2, px: Uint8Array.from([0, 128, 255, 10, 20, 30]) });
    expect(imageSize(png)).toEqual({ w: 3, h: 2 });
    expect([...decodePng(png)!.px]).toEqual([0, 128, 255, 10, 20, 30]);
  });

  it('JPEG 1×1 με τον αποκωδικοποιητή του pdf.js', async () => {
    const jpg = Buffer.from(JPEG_1X1, 'base64');
    expect(imageSize(jpg)).toEqual({ w: 1, h: 1 });
    const g = await decodeImage(jpg);
    expect(g).toMatchObject({ w: 1, h: 1 });
    expect(Math.abs(g!.px[0] - 96)).toBeLessThanOrEqual(4);
  });

  it('άλλη μορφή ή χαλασμένο αρχείο: null', async () => {
    expect(await decodeImage(Buffer.from('GIF89a'))).toBeNull();
    expect(await decodeImage(Buffer.from([0xff, 0xd8, 0xff, 0, 1, 2]))).toBeNull();
  });
});

describe('EPUB: DRM και ασφάλεια', () => {
  const enc = (uri: string, alg = 'http://www.idpf.org/2008/embedding') =>
    `<?xml version="1.0"?><encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="${alg}"/><enc:CipherData><enc:CipherReference URI="${uri}"/></enc:CipherData></enc:EncryptedData></encryption>`;

  it('απόκρυψη γραμματοσειρών (IDPF / Adobe): δεν είναι DRM, το βιβλίο διαβάζεται', async () => {
    for (const alg of ['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']) {
      const b = await read(makeEpub({ chapters: ['<p>1.e4 e5</p>'], encryption: enc('OEBPS/fonts/Text.otf', alg), files: [['OEBPS/fonts/Text.otf', Buffer.alloc(64, 7)]] }));
      expect(b.paragraphs[0].text).toBe('1.e4 e5');
    }
  });

  it('κρυπτογραφημένο κείμενο: καθαρό μήνυμα για DRM', async () => {
    await expect(read(makeEpub({ chapters: ['<p>x</p>'], encryption: enc('OEBPS/ch0.xhtml', 'http://www.w3.org/2001/04/xmlenc#aes128-cbc') }))).rejects.toThrow(/DRM/);
  });

  it('zip-slip: ονόματα έξω από τον φάκελο αγνοούνται, και το spine δεν βγαίνει από τη ρίζα', async () => {
    expect(safeZipName('OEBPS/ch0.xhtml')).toBe(true);
    for (const bad of ['../evil.xhtml', 'OEBPS/../../evil.xhtml', '/etc/passwd', 'C:/x.xhtml', 'OEBPS\\x.xhtml']) expect(safeZipName(bad)).toBe(false);
    const epub = makeEpub({
      chapters: ['<p>safe</p>'],
      manifest: '<item id="evil" href="../../evil.xhtml" media-type="application/xhtml+xml"/>',
      spineExtra: '<itemref idref="evil"/>',
      files: [['../evil.xhtml', xhtml('<p>evil</p>')]],
    });
    const zip = new Zip(epub);
    expect([...zip.entries.keys()].some((k) => k.includes('..'))).toBe(false);
    const b = await read(epub);
    expect(b.paragraphs.map((p) => p.text)).toEqual(['safe']);
  });

  it('zip-bomb: όριο στο μέγεθος μετά την αποσυμπίεση', async () => {
    const big = makeEpub({ chapters: [`<p>${'x '.repeat(20_000)}</p>`] });
    const keep = ZIP_LIMITS.entry;
    ZIP_LIMITS.entry = 10_000;
    try {
      await expect(read(big)).rejects.toThrow(/όριο ασφαλείας/);
    } finally {
      ZIP_LIMITS.entry = keep;
    }
  });

  it('όχι ZIP / χωρίς container.xml: μήνυμα για τον χρήστη', async () => {
    await expect(read(Buffer.from('not a zip at all'))).rejects.toThrow(/δεν είναι EPUB/);
    await expect(read(makeZip([['mimetype', 'application/epub+zip']]))).rejects.toThrow(/container\.xml/);
  });

  it('entities και CSS', () => {
    // (&nbsp; stays NBSP here; becomes a space during paragraph whitespace collapsing)
    expect(decodeEntities('a&nbsp;b &#x2658;&#9816; &ndash;&hellip; &eacute; &amp;lt; &unknown;')).toBe(`a${String.fromCharCode(160)}b ♘♘ –… é &lt; &unknown;`);
    const [r] = parseCss('/* σχόλιο */ @font-face { font-family: X } .chapter > p.m::first-line, .x::before { font-weight: 600 }');
    expect(r).toMatchObject({ tag: 'p', classes: ['m'], anc: [{ classes: ['chapter'] }], decl: { bold: true } });
  });
});

// ---------------------------------------------------------------------------

describe('EPUB: ανέβασμα από το παράθυρο', () => {
  let server: http.Server;
  let base: string;
  const opened: string[] = [];
  const created: string[] = [];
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
    for (const id of created) fs.rmSync(path.join(os.tmpdir(), 'knightbase-book', id), { recursive: true, force: true });
  });
  const upload = (body: Buffer | string, type = 'application/epub+zip') =>
    fetch(`${base}/api/book/upload?name=${encodeURIComponent('Δοκιμή.epub')}&shapes=0`, { method: 'POST', headers: { 'Content-Type': type }, body: typeof body === 'string' ? body : new Uint8Array(body) });
  async function finished(id: string): Promise<{ status: string; error?: string; title: string }> {
    for (let i = 0; i < 200; i++) {
      const { jobs } = (await (await fetch(`${base}/api/book/imports`)).json()) as { jobs: Array<{ id: string; status: string; error?: string; title: string }> };
      const j = jobs.find((x) => x.id === id);
      if (j && !['reading', 'parsing', 'importing'].includes(j.status)) return j;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('η εργασία δεν τελείωσε');
  }

  it('application/epub+zip: το EPUB γίνεται βάση (από τα πρώτα bytes, όχι από το όνομα)', async () => {
    const r = await upload(makeEpub({ chapters: ['<h1>Chapter 1</h1><p><b>1.e4 e5 2.♘f3 ♘c6 3.♗b5</b></p><p>A) 3.♗c4 ♗c5 is the Italian.</p>'] }));
    expect(r.status).toBe(200);
    const { job } = (await r.json()) as { job: { id: string } };
    created.push(job.id);
    const done = await finished(job.id);
    expect(done.status).toBe('done');
    expect(done.title).toBe('Δοκιμαστικό & βιβλίο');
    expect(opened.at(-1)!.replace(/\s+/g, ' ')).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5 (3. Bc4 Bc5');
  });

  it('δεν είναι ZIP: 400· DRM: σφάλμα της εργασίας με καθαρό μήνυμα', async () => {
    const r = await upload('%PDF-1.4 not an epub');
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: string }).error).toMatch(/δεν είναι EPUB/);
    const enc = `<encryption xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:CipherData><enc:CipherReference URI="OEBPS/ch0.xhtml"/></enc:CipherData></enc:EncryptedData></encryption>`;
    const r2 = await upload(makeEpub({ chapters: ['<p>x</p>'], encryption: enc }));
    const { job } = (await r2.json()) as { job: { id: string } };
    created.push(job.id);
    const done = await finished(job.id);
    expect(done.status).toBe('error');
    expect(done.error).toMatch(/DRM/);
  });
});

/** 1x1 JPEG (gray 96), created with Windows GDI+: just to verify the decoder loads and works. */
const JPEG_1X1 =
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAQCAwMDAgQDAwMEBAQEBQkGBQUFBQsICAYJDQsNDQ0LDAwOEBQRDg8TDwwMEhgSExUWFxcXDhEZGxkWGhQWFxb/2wBDAQQEBAUFBQoGBgoWDwwPFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhb/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDz+iiigD//2Q==';
