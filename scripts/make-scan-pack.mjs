// Scanned-book pack: optional download from "Book to Database" (src/server/books/scanpack.ts).
// Contains the OCR engine (PaddleOCR PP-OCRv6 small + onnxruntime-node, Windows x64 CPU-only:
// DirectML.dll / dxcompiler.dll are omitted and loaded only on demand) and chess-diagram-net, unchanged.
// The files match what was tested in the app: <dir>\\ocr\\ppocr and <dir>\\diagram\\cdn (default
// %LOCALAPPDATA%\\KnightBase or \\Ruru). ONNX Runtime and PaddleOCR licenses are downloaded once into .tools/.
// Writes release/scan-pack/Ruru-Chess-Scan-Pack-win-x64.zip and prints size and SHA-256 for SCAN_PACKS.
// `--target`: same pack for another OS (linux-x64, linux-arm64, darwin-arm64), with that platform's
// onnxruntime-node binaries (the npm package ships all of them): Ruru-Chess-Scan-Pack-<target>.zip. Without `--target` (win32-x64),
// behavior is unchanged. darwin-x64 is unsupported: onnxruntime-node 1.31.1 has no Intel Mac binary.
// `--layout <file.onnx>`: also the page layout model (PP-DocLayout-S, src/server/books/layout.ts), as `layout` in ppocr.json.
// Usage: node scripts/make-scan-pack.mjs [--from <dir>] [--target win32-x64|linux-x64|linux-arm64|darwin-arm64] [--layout <file.onnx>]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = process.argv.indexOf('--from');
const from =
  at > 0
    ? path.resolve(process.argv[at + 1])
    : ['KnightBase', 'Ruru'].map((n) => path.join(process.env.LOCALAPPDATA ?? '', n)).find((d) => fs.existsSync(path.join(d, 'ocr', 'ppocr', 'ppocr.json')));
if (!from) throw new Error('Δεν βρέθηκε ο αναγνώστης (ocr\\ppocr): δώσε --from <φάκελος>');
const ppocr = path.join(from, 'ocr', 'ppocr');
const cdn = path.join(from, 'diagram', 'cdn');
const out = path.join(root, 'release', 'scan-pack');
const stage = path.join(out, 'stage');
const tools = path.join(root, '.tools');
const sevenZip = path.join(root, 'node_modules', '7zip-bin', 'win', 'x64', '7za.exe');
const ortNode = path.join(ppocr, 'node_modules', 'onnxruntime-node');
const ORT = JSON.parse(fs.readFileSync(path.join(ortNode, 'package.json'), 'utf8')).version;

// per-OS native libraries (loaded by onnxruntime_binding.node; excludes DirectML / CUDA)
const NATIVE = {
  'win32-x64': ['onnxruntime.dll', 'onnxruntime_binding.node'],
  'linux-x64': ['libonnxruntime.so.1', 'onnxruntime_binding.node'],
  'linux-arm64': ['libonnxruntime.so.1', 'onnxruntime_binding.node'],
  'darwin-arm64': ['libonnxruntime.1.dylib', 'onnxruntime_binding.node'],
};
const LABEL = { 'win32-x64': 'Windows x64', 'linux-x64': 'Linux x64', 'linux-arm64': 'Linux arm64', 'darwin-arm64': 'macOS arm64' };
const ti = process.argv.indexOf('--target');
const target = ti > 0 ? process.argv[ti + 1] : 'win32-x64';
if (!NATIVE[target]) throw new Error(`Άγνωστο --target ${target}: ${Object.keys(NATIVE).join(', ')} (το darwin-x64 δεν υπάρχει στο onnxruntime-node ${ORT})`);
const WIN = target === 'win32-x64';

/** License text from the official repository (downloaded once into .tools/). */
async function licenseText(cacheName, url) {
  const file = path.join(tools, cacheName);
  if (!fs.existsSync(file)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    fs.mkdirSync(tools, { recursive: true });
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return file;
}

fs.rmSync(stage, { recursive: true, force: true });
const put = (src, rel) => {
  if (!fs.existsSync(src)) throw new Error(`Λείπει: ${src}`);
  const dst = path.join(stage, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.cpSync(src, dst, { recursive: true });
};

// OCR engine: both models, onnxruntime (JS + `target` native libraries), and licenses
const P = 'ocr/ppocr';
put(path.join(ppocr, 'ppocr.json'), `${P}/ppocr.json`);
for (const m of ['small_det', 'small_rec']) for (const f of ['inference.onnx', 'inference.yml']) put(path.join(ppocr, 'models', m, f), `${P}/models/${m}/${f}`);
const li = process.argv.indexOf('--layout');
if (li > 0) {
  const rel = 'models/layout/pp_doclayout_s.onnx';
  put(path.resolve(process.argv[li + 1]), `${P}/${rel}`);
  const manifest = path.join(stage, P, 'ppocr.json');
  fs.writeFileSync(manifest, JSON.stringify({ ...JSON.parse(fs.readFileSync(manifest, 'utf8')), layout: rel }, null, 2) + '\n');
}
for (const f of ['package.json', 'README.md', 'dist']) put(path.join(ortNode, f), `${P}/node_modules/onnxruntime-node/${f}`);
const bin = `bin/napi-v6/${target.replace('-', '/')}`;
for (const f of NATIVE[target]) put(path.join(ortNode, bin, f), `${P}/node_modules/onnxruntime-node/${bin}/${f}`);
const ortCommon = path.join(ppocr, 'node_modules', 'onnxruntime-common');
for (const f of ['package.json', 'README.md', 'dist']) put(path.join(ortCommon, f), `${P}/node_modules/onnxruntime-common/${f}`);
// (from jsDelivr, which keeps per-version files: github.com/microsoft/onnxruntime returns 404 as of 11/2026)
const ortRaw = `https://cdn.jsdelivr.net/gh/microsoft/onnxruntime@v${ORT}`;
put(await licenseText(`onnxruntime-${ORT}-LICENSE.txt`, `${ortRaw}/LICENSE`), `${P}/LICENSE-onnxruntime.txt`);
put(await licenseText(`onnxruntime-${ORT}-ThirdPartyNotices.txt`, `${ortRaw}/ThirdPartyNotices.txt`), `${P}/ThirdPartyNotices-onnxruntime.txt`);
put(await licenseText('PaddleOCR-LICENSE.txt', 'https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/main/LICENSE'), `${P}/LICENSE-PaddleOCR.txt`);
// diagrams: complete, unchanged, with its license
put(cdn, 'diagram/cdn');

fs.writeFileSync(
  path.join(stage, 'README.txt'),
  [
    `Ruru Chess - Πακέτο σκαναρισμένων βιβλίων / Scanned books pack (${LABEL[target]})`,
    '',
    ...(WIN
      ? [
          'Προαιρετικό πακέτο που κατεβάζει το «Βιβλίο σε βάση» του Ruru Chess, για να διαβάζει τα σκαναρισμένα βιβλία πολύ',
          'καλύτερα από το OCR των Windows. Μπαίνει στο %LOCALAPPDATA%\\Ruru (ή \\KnightBase). Αφαίρεση: σβήσε τους φακέλους',
          'ocr\\ppocr και diagram\\cdn εκεί.',
          '',
          'Optional pack downloaded by Ruru Chess (Book to Database) to read scanned books much better than Windows OCR.',
          'It is placed in %LOCALAPPDATA%\\Ruru (or \\KnightBase). To remove it, delete the ocr\\ppocr and diagram\\cdn folders there.',
        ]
      : [
          'Προαιρετικό πακέτο που κατεβάζει το «Βιβλίο σε βάση» του Ruru Chess, για να διαβάζει τα σκαναρισμένα βιβλία.',
          `Μπαίνει στο ${target.startsWith('darwin') ? '~/Library/Application Support/Ruru' : '~/.local/share/Ruru (ή $XDG_DATA_HOME/Ruru)'}. Αφαίρεση: σβήσε τους φακέλους`,
          'ocr/ppocr και diagram/cdn εκεί.',
          '',
          'Optional pack downloaded by Ruru Chess (Book to Database) to read scanned books.',
          `It is placed in ${target.startsWith('darwin') ? '~/Library/Application Support/Ruru' : '~/.local/share/Ruru (or $XDG_DATA_HOME/Ruru)'}. To remove it, delete the ocr/ppocr and diagram/cdn folders there.`,
        ]),
    '',
    'Contents:',
    '- ocr/ppocr/models: PP-OCRv6_small_det and PP-OCRv6_small_rec (PaddleOCR, PaddlePaddle Authors), unmodified,',
    '  Apache License 2.0 (LICENSE-PaddleOCR.txt). https://github.com/PaddlePaddle/PaddleOCR',
    `- ocr/ppocr/node_modules: onnxruntime-node and onnxruntime-common ${ORT} (Microsoft), unmodified, MIT`,
    ...(WIN
      ? [
          '  (LICENSE-onnxruntime.txt, ThirdPartyNotices-onnxruntime.txt). Windows x64, CPU only: DirectML.dll and',
          '  dxcompiler.dll are left out. https://github.com/microsoft/onnxruntime',
        ]
      : [`  (LICENSE-onnxruntime.txt, ThirdPartyNotices-onnxruntime.txt). ${LABEL[target]}, CPU only.`, '  https://github.com/microsoft/onnxruntime']),
    '- diagram/cdn: Chess Diagram Net, unmodified, AGPL-3.0-or-later (diagram/cdn/LICENSE).',
    '  https://github.com/regard2462/chess-diagram-net',
    '',
  ].join('\r\n'),
);

fs.mkdirSync(out, { recursive: true });
const zip = path.join(out, `Ruru-Chess-Scan-Pack-${WIN ? 'win-x64' : target}.zip`);
fs.rmSync(zip, { force: true });
execFileSync(sevenZip, ['a', '-tzip', '-mx=9', zip, '*'], { cwd: stage, stdio: 'ignore', windowsHide: true });
fs.rmSync(stage, { recursive: true, force: true });
const data = fs.readFileSync(zip);
console.log(`${path.relative(root, zip)}\n  bytes:  ${data.length}\n  sha256: ${crypto.createHash('sha256').update(data).digest('hex')}`);
