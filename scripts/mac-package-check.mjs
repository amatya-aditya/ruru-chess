// Full check of the packaged "Ruru Chess.app" running on real macOS:
// 1. Server runs from inside the .app using the bundled Node 24
// 2. Core APIs (/api/library, /api/otb/tournaments, /api/update, /api/fs/*, /api/book/scanpack)
// 3. Bundled 7za + real .zip PGN import into SQLite database + game read
// 4. Real Stockfish download for macOS + live UCI analysis (multi-PV)
// 5. Books with the trimmed node_modules of the .app: PDF (pdfjs-dist) + EPUB→PDF (Electron IPC printHtmlToPdf)
// 6. Tactics & lessons (ts-fsrs + SQLite tactics DB)
// 7. Open a 2nd native Electron window (Board with Stockfish) + macOS screencapture
// 8. Interactive UI check (Library, Board with drag move, OTB, Bots, Training, Books, Settings) + screenshots
// Usage: node scripts/mac-package-check.mjs "<.../Ruru Chess.app>" <screenshots folder>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const [appPath, shots] = process.argv.slice(2);
if (!appPath || !shots) throw new Error('Χρήση: node scripts/mac-package-check.mjs "<Ruru Chess.app>" <φάκελος για screenshots>');
const port = Number(process.env.KNIGHTBASE_PORT || 4751);
const arch = process.env.ARCH || process.arch;
const base = `http://127.0.0.1:${port}`;
const appRoot = path.join(appPath, 'Contents', 'Resources', 'app');
const appRootReal = fs.realpathSync(appRoot);
const nodeBin = path.join(appRoot, 'node', 'bin', 'node');
const pkg = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
const check = (cond, msg, detail = '') => {
  if (cond) console.log(`✓ ${msg}`);
  else {
    failed++;
    console.error(`✗ ${msg}${detail ? `: ${detail}` : ''}`);
  }
};

async function req(method, url, body, extraHeaders = {}, timeout = 20_000) {
  const isRaw = body instanceof Uint8Array || Buffer.isBuffer(body);
  const headers = { Connection: 'close', ...extraHeaders };
  if (body !== undefined && !isRaw && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + url, {
    method,
    headers,
    body: body === undefined ? undefined : isRaw ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const buf = Buffer.from(await res.arrayBuffer());
  const text = buf.toString('utf8');
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, body: json, text, buf };
}
const get = (url, timeout = 15_000) => req('GET', url, undefined, {}, timeout);
const post = (url, body, timeout = 30_000) => req('POST', url, body, {}, timeout);

/** Minimal valid 1-page PDF containing a chess game (for testing pdfjs-dist inside the .app). */
function makeMinimalChessPdf() {
  const lines = [
    { text: 'Chapter 1 - Open Games', size: 16 },
    { text: '1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7', bold: true },
    { text: 'A classic Spanish opening position for both sides.' },
  ];
  const esc = (s) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const ops = lines.map((l, i) => `BT /${l.bold ? 'F2' : 'F1'} ${l.size ?? 10} Tf 72 ${740 - i * 30} Td (${esc(l.text)}) Tj ET`).join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(ops, 'latin1')} >>\nstream\n${ops}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** Minimal valid DRM-free EPUB (built with /usr/bin/zip) for testing Electron IPC printHtmlToPdf. */
function makeMinimalEpub(workDir) {
  const dir = path.join(workDir, 'epub-src');
  fs.mkdirSync(path.join(dir, 'META-INF'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'OEBPS'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'mimetype'), 'application/epub+zip');
  fs.writeFileSync(
    path.join(dir, 'META-INF', 'container.xml'),
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  fs.writeFileSync(
    path.join(dir, 'OEBPS', 'content.opf'),
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Mac Study Test</dc:title>
    <dc:creator>Ruru Test</dc:creator>
    <dc:identifier id="bookid">urn:uuid:11111111-2222-3333-4444-555555555555</dc:identifier>
  </metadata>
  <manifest>
    <item id="c0" href="ch0.xhtml" media-type="application/xhtml+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
  </manifest>
  <spine><itemref idref="c0"/></spine>
</package>`,
  );
  fs.writeFileSync(path.join(dir, 'OEBPS', 'style.css'), '.main { font-weight: 700; }');
  fs.writeFileSync(
    path.join(dir, 'OEBPS', 'ch0.xhtml'),
    '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><link rel="stylesheet" href="style.css"/></head><body><h1>Chapter 1</h1><p class="main">1. e4 e5 2. Nf3 Nc6 3. Bb5 a6</p></body></html>',
  );
  const out = path.join(workDir, 'study.epub');
  execFileSync('/usr/bin/zip', ['-q', '-X', '-0', out, 'mimetype'], { cwd: dir });
  execFileSync('/usr/bin/zip', ['-q', '-X', '-r', out, 'META-INF', 'OEBPS'], { cwd: dir });
  return fs.readFileSync(out);
}

// 1. Packaged server with bundled Node 24
let version = null;
for (const deadline = Date.now() + 90_000; !version && Date.now() < deadline; ) {
  try {
    const r = await get('/api/version', 2000);
    if (r.status === 200 && r.body?.name === 'KnightBase') version = r.body;
  } catch {
    // not open yet
  }
  if (!version) await sleep(1000);
}
if (!version) throw new Error(`Ο server δεν απάντησε στο ${base}/api/version μέσα σε 90″`);
check(version.version === pkg.version, `έκδοση ${version.version}`, `περίμενα ${pkg.version}`);
const bundled = execFileSync(nodeBin, ['--version'], { encoding: 'utf8' }).trim().replace(/^v/, '');
check(version.node === bundled && /^24\./.test(bundled), `Node ${version.node} (το ενσωματωμένο)`, `ενσωματωμένο: ${bundled}`);
check(fs.realpathSync(version.root) === appRootReal, `APP_ROOT μέσα στο .app: ${version.root}`);
const cmd = execFileSync('ps', ['-o', 'command=', '-p', String(version.pid)], { encoding: 'utf8' }).trim();
check([nodeBin, path.join(appRootReal, 'node', 'bin', 'node')].some((p) => cmd.startsWith(`${p} `)), 'ο server τρέχει από το node/bin/node του .app', cmd);

// 2. Core APIs + macOS directories + ScanPack status
const lib = await get('/api/library');
check(lib.status === 200 && Array.isArray(lib.body?.databases), '/api/library', `${lib.status} ${lib.text.slice(0, 200)}`);
const otb = await get('/api/otb/tournaments', 60_000);
check(otb.status === 200, '/api/otb/tournaments', `${otb.status} ${otb.text.slice(0, 200)}`);
const quick = await get('/api/fs/quick');
check(quick.status === 200 && Array.isArray(quick.body) && quick.body.length > 0, '/api/fs/quick (φάκελοι macOS)', quick.text.slice(0, 150));
const fsRoot = await get('/api/fs/list');
check(fsRoot.status === 200 && fsRoot.body?.dir === '/', '/api/fs/list (ρίζα /)', fsRoot.text.slice(0, 150));
const sp = await get('/api/book/scanpack');
const expectScanPack = arch === 'arm64';
check(
  sp.status === 200 && sp.body?.supported === expectScanPack && (!expectScanPack || sp.body?.bytes > 0) && sp.body?.target === `darwin-${arch}`,
  `/api/book/scanpack (darwin-${arch})`,
  sp.text.slice(0, 180),
);
const upd = await get('/api/update', 30_000);
if (upd.status === 200) {
  const u = upd.body ?? {};
  check(u.installed !== true && !u.setup, '/api/update: χωρίς εγκαταστάτη των Windows', JSON.stringify(u));
  check(u.portable == null || u.portable.endsWith(`/Ruru-Chess-macOS-${arch}.dmg`), `/api/update: πακέτο ${u.portable ?? '— (η τελευταία έκδοση δεν έχει ακόμη .dmg)'}`, u.portable);
} else {
  console.warn(`! /api/update: ${upd.status} (π.χ. όριο αιτημάτων του GitHub): ο έλεγχος του πακέτου ενημέρωσης παραλείπεται`);
}

// 3. Bundled 7za + real .zip PGN import into SQLite database + game read
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-mac-check-'));
let dbId = '';
let stockfishOk = false;
try {
  const sevenZa = path.join(appRoot, 'node_modules', '7zip-bin', 'mac', arch, '7za');
  const pgn = [
    '[Event "Ruru Mac Test"]',
    '[Site "Apple Silicon"]',
    '[Date "2026.12.08"]',
    '[White "Kasparov, Garry"]',
    '[Black "Karpov, Anatoly"]',
    '[Result "*"]',
    '',
    '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 *',
    '',
  ].join('\n');
  const pgnPath = path.join(work, 'game.pgn');
  const zipPath = path.join(work, 'mac-games.zip');
  fs.writeFileSync(pgnPath, pgn);
  execFileSync('/usr/bin/zip', ['-q', '-j', zipPath, pgnPath]);
  execFileSync(sevenZa, ['x', '-y', `-o${path.join(work, 'out')}`, zipPath], { stdio: 'ignore' });
  check(fs.readFileSync(path.join(work, 'out', 'game.pgn'), 'utf8') === pgn, `το 7za του .app αποσυμπιέζει zip (mac/${arch}/7za)`);

  const created = await post('/api/library/new', { name: 'Mac Test DB' });
  dbId = created.body?.entry?.id ?? '';
  check(created.status === 200 && Boolean(dbId), 'δημιουργία βάσης SQLite (Mac Test DB)', created.text.slice(0, 180));
  if (dbId) {
    const imp = await post(`/api/library/${dbId}/import`, { path: zipPath });
    const jobId = imp.body?.job?.id;
    check(imp.status === 200 && Boolean(jobId), 'εκκίνηση εισαγωγής .zip PGN μέσω server', imp.text.slice(0, 180));
    let job = imp.body?.job;
    for (const deadline = Date.now() + 30_000; job && job.status === 'running' && Date.now() < deadline; ) {
      await sleep(300);
      const jobs = (await get('/api/jobs')).body ?? [];
      job = jobs.find((j) => j.id === jobId) ?? job;
    }
    check(job?.status === 'done', 'ολοκλήρωση εισαγωγής .zip PGN', JSON.stringify(job));
    const info = await get(`/api/db/${dbId}/info`);
    const gameCount = info.body?.stats?.games ?? info.body?.games;
    check(info.status === 200 && gameCount === 1, 'βάση έχει 1 παρτίδα μετά το import', info.text.slice(0, 180));
    const g = await get(`/api/db/${dbId}/game/1`);
    check(g.status === 200 && /Kasparov, Garry/.test(g.body?.pgn ?? '') && /Bb5/.test(g.body?.pgn ?? ''), 'ανάγνωση παρτίδας από SQLite', g.text.slice(0, 200));
  }

  // 4. Real Stockfish download (macOS) + live UCI analysis (multi-PV)
  const sfStart = await post('/api/stockfish/install', {}, 30_000);
  check(sfStart.status === 200, 'εκκίνηση λήψης Stockfish για macOS', sfStart.text.slice(0, 180));
  let sf = null;
  for (const deadline = Date.now() + 120_000; Date.now() < deadline; ) {
    const r = await get('/api/stockfish', 10_000);
    sf = r.body;
    const st = sf?.state?.status;
    if (st === 'done' || st === 'error') break;
    await sleep(1000);
  }
  if (sf?.state?.status === 'done' && sf?.installed?.id) {
    check(true, `εγκατάσταση Stockfish: ${sf.installed.name}`);
    const mv = await post(
      '/api/engine/move',
      { engineId: sf.installed.id, fen: 'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4', depth: 8, multipv: 2 },
      30_000,
    );
    const okMove = mv.status === 200 && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(mv.body?.bestmove ?? '') && Array.isArray(mv.body?.lines) && mv.body.lines.length >= 2;
    check(okMove, `ζωντανή ανάλυση Stockfish UCI (bestmove=${mv.body?.bestmove ?? '—'}, lines=${mv.body?.lines?.length ?? 0})`, mv.text.slice(0, 240));
    stockfishOk = okMove;
  } else if (/403|429|rate limit/i.test(sf?.state?.error ?? '')) {
    console.warn(`! Λήψη Stockfish: όριο αιτημάτων GitHub (${sf.state.error}) — παραλείπεται η ανάλυση`);
  } else {
    check(false, 'λήψη και έλεγχος Stockfish στο macOS', JSON.stringify(sf));
  }

  // 5. Books with the trimmed node_modules of the .app: PDF (pdfjs-dist) + EPUB→PDF (Electron IPC printHtmlToPdf)
  const pdfBuf = makeMinimalChessPdf();
  const pdfUp = await req('POST', '/api/book/upload?name=mac-test.pdf&title=MacBook', pdfBuf, { 'Content-Type': 'application/pdf' }, 30_000);
  const bookJobId = pdfUp.body?.job?.id;
  check(pdfUp.status === 200 && Boolean(bookJobId), 'ανέβασμα PDF βιβλίου (pdfjs-dist μέσα στο .app)', pdfUp.text.slice(0, 180));
  if (bookJobId) {
    let bJob = pdfUp.body?.job;
    for (const deadline = Date.now() + 45_000; bJob && !['done', 'error', 'cancelled'].includes(bJob.status) && Date.now() < deadline; ) {
      await sleep(400);
      const list = (await get('/api/book/imports')).body?.jobs ?? [];
      bJob = list.find((j) => j.id === bookJobId) ?? bJob;
    }
    check(bJob?.status === 'done' && (bJob?.stats?.games ?? 0) >= 1, `εισαγωγή PDF βιβλίου σε βάση (games=${bJob?.stats?.games ?? 0})`, JSON.stringify(bJob));
    // wait for the related library job to finish as well so SIGTERM exits immediately
    if (bJob?.jobId) {
      for (const deadline = Date.now() + 20_000; Date.now() < deadline; ) {
        const jobs = (await get('/api/jobs')).body ?? [];
        const lj = jobs.find((j) => j.id === bJob.jobId);
        if (!lj || lj.status !== 'running') break;
        await sleep(300);
      }
    }
  }

  const epubBuf = makeMinimalEpub(work);
  const epubRes = await req('POST', '/api/book/epub-to-pdf?name=mac-study.epub', epubBuf, { 'Content-Type': 'application/epub+zip' }, 60_000);
  const isPdf = epubRes.status === 200 && epubRes.buf.subarray(0, 5).toString('latin1') === '%PDF-';
  check(isPdf, `EPUB→PDF μέσω Electron IPC printHtmlToPdf (${epubRes.buf.length} bytes)`, `${epubRes.status} ${epubRes.text.slice(0, 160)}`);

  // 5b. Native macOS Vision OCR (macos-ocr): PDF rendering, A/B language correction, and scanned PDF import
  const ocrBin = path.join(appRoot, 'src', 'server', 'books', 'macos-ocr');
  check(fs.existsSync(ocrBin), 'υπάρχει ο μεταγλωττισμένος βοηθός macos-ocr μέσα στο .app', ocrBin);
  if (fs.existsSync(ocrBin)) {
    const srcPdf = path.join(work, 'ocr-src.pdf');
    const bmpPath = path.join(work, 'ocr-p1.bmp');
    const ocrLines = [
      { text: 'Chapter 1 - Vision OCR Test', size: 16 },
      { text: '1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7 6.Re1 b5', bold: true },
      { text: '7.Bb3 d6 8.c3 O-O 9.h3 Na5 10.Bc2 c5 11.d4 Qc7 12.Nbd2 cxd4', bold: true },
      { text: 'Sample: 12...Nxf7+ 13.Kxf7 Qh4+ 14.g3 Qxd4+ 15.Kg2 O-O-O 16.exd5 e8=Q+' },
    ];
    const escOcr = (s) => s.replace(/[\\()]/g, (c) => `\\${c}`);
    const ocrOps = ocrLines.map((l, i) => `BT /${l.bold ? 'F2' : 'F1'} ${l.size ?? 11} Tf 50 ${740 - i * 28} Td (${escOcr(l.text)}) Tj ET`).join('\n');
    const ocrObjs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
      `<< /Length ${Buffer.byteLength(ocrOps, 'latin1')} >>\nstream\n${ocrOps}\nendstream`,
    ];
    let ocrPdfOut = '%PDF-1.4\n';
    const ocrOffs = [];
    ocrObjs.forEach((o, i) => {
      ocrOffs.push(Buffer.byteLength(ocrPdfOut, 'latin1'));
      ocrPdfOut += `${i + 1} 0 obj\n${o}\nendobj\n`;
    });
    const ocrXref = Buffer.byteLength(ocrPdfOut, 'latin1');
    ocrPdfOut += `xref\n0 ${ocrObjs.length + 1}\n0000000000 65535 f \n${ocrOffs.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
    ocrPdfOut += `trailer\n<< /Size ${ocrObjs.length + 1} /Root 1 0 R >>\nstartxref\n${ocrXref}\n%%EOF\n`;
    fs.writeFileSync(srcPdf, Buffer.from(ocrPdfOut, 'latin1'));
    const runHelper = (input, extraEnv = {}) => {
      const r = spawnSync(ocrBin, [srcPdf, 'en-US'], { input, encoding: 'utf8', timeout: 60_000, env: { ...process.env, ...extraEnv } });
      const parsed = (r.stdout || '')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('{'))
        .map((l) => JSON.parse(l));
      return { status: r.status, stderr: r.stderr, parsed };
    };
    const rOn = runHelper(`render\t1\t1800\t${bmpPath}\t1\n`);
    const pageOn = rOn.parsed[1];
    const txtOn = (pageOn?.lines ?? []).map((l) => l.map((w) => w[4]).join(' ')).join(' | ');
    console.log(`  [macos-ocr langCorrection=1] ${txtOn}`);
    check(rOn.status === 0 && fs.existsSync(bmpPath) && /e4/.test(txtOn) && /Nf3|Bb5/.test(txtOn), 'macos-ocr render + Vision OCR (langCorrection=1)', txtOn || rOn.stderr);

    if (fs.existsSync(bmpPath)) {
      const rOff = runHelper(`ocr\t1\t${bmpPath}\n`, { RURU_OCR_LANG_CORRECTION: '0' });
      const pageOff = rOff.parsed[1];
      const txtOff = (pageOff?.lines ?? []).map((l) => l.map((w) => w[4]).join(' ')).join(' | ');
      console.log(`  [macos-ocr langCorrection=0] ${txtOff}`);
      check(rOff.status === 0 && /e4/.test(txtOff) && /Nf3|Bb5/.test(txtOff), 'macos-ocr Vision OCR (langCorrection=0)', txtOff || rOff.stderr);

      // Wrap the raster BMP in a pure scanned PDF (0 text layer) and upload it to the live .app server
      const { readBmp } = await import('../src/server/books/vision.ts');
      const { snipPdf } = await import('../src/server/books/snip.ts');
      const scanBuf = snipPdf([{ img: readBmp(fs.readFileSync(bmpPath)), dpi: 210 }]);
      const scanUp = await req('POST', '/api/book/upload?name=mac-scan.pdf&title=MacScanBook', scanBuf, { 'Content-Type': 'application/pdf' }, 30_000);
      const scanJobId = scanUp.body?.job?.id;
      check(scanUp.status === 200 && Boolean(scanJobId), 'ανέβασμα σκαναρισμένου PDF (0 text layer) για macOS Vision OCR', scanUp.text.slice(0, 180));
      if (scanJobId) {
        let sJob = scanUp.body?.job;
        for (const deadline = Date.now() + 60_000; sJob && !['done', 'error', 'cancelled'].includes(sJob.status) && Date.now() < deadline; ) {
          await sleep(400);
          const list = (await get('/api/book/imports')).body?.jobs ?? [];
          sJob = list.find((j) => j.id === scanJobId) ?? sJob;
        }
        check(
          sJob?.status === 'done' && (sJob?.stats?.ocrPages ?? 0) >= 1 && (sJob?.stats?.games ?? 0) >= 1,
          `εισαγωγή σκαναρισμένου PDF μέσω macOS Vision OCR (ocrPages=${sJob?.stats?.ocrPages ?? 0}, games=${sJob?.stats?.games ?? 0}, moves=${sJob?.stats?.moves ?? 0})`,
          JSON.stringify(sJob),
        );
        if (sJob?.jobId) {
          for (const deadline = Date.now() + 20_000; Date.now() < deadline; ) {
            const jobs = (await get('/api/jobs')).body ?? [];
            const lj = jobs.find((j) => j.id === sJob.jobId);
            if (!lj || lj.status !== 'running') break;
            await sleep(300);
          }
        }
        if (sJob?.dbId) {
          const sgGame = await get(`/api/db/${sJob.dbId}/game/1`);
          check(sgGame.status === 200 && /Nf3/.test(sgGame.body?.pgn ?? '') && /Bb5/.test(sgGame.body?.pgn ?? ''), 'παρτίδα από macOS Vision OCR έχει έγκυρες κινήσεις PGN', sgGame.text.slice(0, 220));
        }
      }
    }
  }

  // 6. Tactics & lessons (ts-fsrs + SQLite tactics DB)
  const eg = await get('/api/tactics/endgame-lessons');
  const egItems = eg.body?.items ?? eg.body?.lessons ?? [];
  check(eg.status === 200 && Array.isArray(egItems) && egItems.length > 0, `μαθήματα φινάλε (${egItems.length})`, eg.text.slice(0, 150));
  const sg = await get('/api/tactics/games');
  const sgItems = sg.body?.items ?? sg.body?.games ?? [];
  check(sg.status === 200 && Array.isArray(sgItems) && sgItems.length > 0, `μαθήματα στρατηγικής (${sgItems.length})`, sg.text.slice(0, 150));
  const decks = await get('/api/tactics/decks');
  const rating = await get('/api/tactics/rating');
  const dash = await get('/api/tactics/dashboard');
  check(decks.status === 200 && rating.status === 200 && dash.status === 200, 'Τακτική (decks / rating / dashboard με ts-fsrs)');

  // 7. Real 2nd Electron window (Board with Stockfish) + macOS screencapture
  fs.mkdirSync(shots, { recursive: true });
  await req('PUT', '/api/settings/ui', { guideSeen: true });
  if (dbId) {
    const winRes = await post('/api/window', {
      origin: base,
      tab: { id: 'mac-electron-board', kind: 'game', title: 'Kasparov – Karpov', source: { dbId, gameId: 1 }, ply: 6, engine: stockfishOk },
    });
    check(winRes.status === 200 && Boolean(winRes.body?.key), 'άνοιγμα 2ου Electron παραθύρου (Σκακιέρα)', winRes.text.slice(0, 150));
    await sleep(4000);
    try {
      execFileSync('screencapture', ['-x', path.join(shots, `desktop-board-${arch}.png`)], { stdio: 'ignore' });
      console.log(`✓ desktop screenshot με ανοιχτή Σκακιέρα Electron: desktop-board-${arch}.png`);
    } catch {
      console.warn('! screencapture desktop-board παραλείφθηκε');
    }
  }

  // 8. Interactive UI check in headless Chrome (Board, drag move, OTB, Bots, Improve, Books, Settings)
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome' });
  } catch {
    const { findChromium } = await import('../src/server/desktop.ts');
    const exe = findChromium();
    if (!exe) throw new Error('Δεν βρέθηκε Chrome / Chromium για το screenshot');
    browser = await chromium.launch({ executablePath: exe });
  }
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    page.on('dialog', (d) => void d.accept());
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('response', (r) => {
      const u = r.url().replace(base, '');
      // 502 on /api/update = temporary GitHub API rate limit from shared CI runner IP
      if (r.status() >= 500 && !(r.status() === 502 && u.startsWith('/api/update'))) errors.push(`${r.status()} ${r.request().method()} ${u}`);
    });

    // 8a. Library
    await page.goto(`${base}/`, { waitUntil: 'load', timeout: 60_000 });
    await page.locator('.db-card', { hasText: 'Mac Test DB' }).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(800);
    const libShot = path.join(shots, `ruru-mac-${arch}.png`);
    await page.screenshot({ path: libShot });
    check(fs.statSync(libShot).size > 10_000, `screenshot Βιβλιοθήκης: ${libShot}`);

    // 8b. Walkthrough of the main tabs (Improve, Play bots, Books, OTB Tournaments)
    await page.locator('.tab').first().waitFor({ timeout: 20_000 });
    const tabClicks = [
      { label: /Improve|Βελτίωση/, shot: null },
      { label: /Play bots|Παίξε με bots/, shot: null },
      { label: /Books|Βιβλία/, shot: `ruru-books-mac-${arch}.png` },
      { label: /OTB Tournaments|OTB Τουρνουά/, shot: `ruru-otb-mac-${arch}.png` },
    ];
    for (const t of tabClicks) {
      const btn = page.locator('.tab', { hasText: t.label }).first();
      if ((await btn.count()) > 0) {
        await btn.click();
        await page.waitForTimeout(1200);
        if (t.shot) await page.screenshot({ path: path.join(shots, t.shot) });
        check(true, `άνοιγμα καρτέλας ${t.label}`);
      } else {
        check(false, `δεν βρέθηκε καρτέλα ${t.label}`);
      }
    }

    // 8c. Settings (in its own #open= view so it also works in multi-window mode)
    const sKey = (
      await post('/api/window', { origin: base, open: false, tab: { id: 'pw-settings', kind: 'settings', title: 'Settings' } })
    ).body?.key;
    if (sKey) {
      await page.goto('about:blank');
      await page.goto(`${base}/#open=${sKey}`, { waitUntil: 'load', timeout: 60_000 });
      await page.locator('section.window.active').waitFor({ timeout: 20_000 });
      await page.waitForTimeout(1000);
      await page.screenshot({ path: path.join(shots, `ruru-settings-mac-${arch}.png`) });
      check(true, 'άνοιγμα Ρυθμίσεων (και screenshot)');
    }

    // 8d. Open Board, check pieces/notation, Stockfish UI, and interactive move (drag f1→e1)
    if (dbId) {
      const bKey = (
        await post('/api/window', {
          origin: base,
          open: false,
          tab: { id: 'pw-board', kind: 'game', title: 'Kasparov – Karpov', source: { dbId, gameId: 1 }, ply: 6, engine: stockfishOk },
        })
      ).body?.key;
      // clean load (not a hash-only change from the previous #open=sKey)
      await page.goto('about:blank');
      await page.goto(`${base}/#open=${bKey}`, { waitUntil: 'load', timeout: 60_000 });
      const boardLoc = page.locator('section.window.active svg.board');
      await boardLoc.waitFor({ timeout: 30_000 });
      await page.locator('section.window.active svg.board[aria-label*="1B2p3/4P3/5N2"]').waitFor({ timeout: 20_000 });
      const pieceCount = await boardLoc.locator('image').count();
      check(pieceCount === 32, `σκακιέρα αποδίδει και τα 32 κομμάτια (βρέθηκαν ${pieceCount})`);
      const notationText = await page.locator('section.window.active .notation').innerText();
      check(notationText.includes('Bb5') || notationText.includes('b5'), 'σημειογραφία παρτίδας στη Σκακιέρα', notationText.slice(0, 120));
      if (stockfishOk) await page.waitForTimeout(2500);
      const boardShot = path.join(shots, `ruru-board-mac-${arch}.png`);
      await page.screenshot({ path: boardShot });
      check(fs.statSync(boardShot).size > 10_000, `screenshot Σκακιέρας: ${boardShot}`);

      // Go to the end of the game (5... Be7) and play 6. Re1 by dragging f1 → e1
      await page.keyboard.press('End');
      await page.locator('section.window.active svg.board[aria-label*="RNBQ1RK1 w kq"]').waitFor({ timeout: 10_000 });
      const box = await boardLoc.boundingBox();
      if (box) {
        const sq = (s) => ({ x: box.x + ('abcdefgh'.indexOf(s[0]) + 0.5) * (box.width / 8), y: box.y + (8.5 - Number(s[1])) * (box.height / 8) });
        const from = sq('f1');
        const to = sq('e1');
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 8 });
        await page.mouse.up();
      }
      await page.locator('section.window.active svg.board[aria-label*="RNBQR1K1 b kq"]').waitFor({ timeout: 10_000 });
      check(true, 'διαδραστική κίνηση στη σκακιέρα με drag (6. Re1)');
    }

    check(errors.length === 0, 'καθόλου σφάλματα JS / HTTP 5xx σε όλες τις οθόνες', errors.join(' | '));
  } finally {
    await browser.close();
  }
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}

if (failed) {
  console.error(`${failed} έλεγχοι απέτυχαν`);
  process.exitCode = 1;
} else console.log('Όλοι οι έλεγχοι πέρασαν.');
