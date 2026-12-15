import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { sevenZipPath } from '../src/server/db/importer.ts';
import { Router } from '../src/server/http.ts';
import {
  fetchScanPack,
  installLayoutModel,
  LAYOUT_MODEL,
  nativeFiles,
  packTarget,
  prepareNative,
  registerScanPack,
  SCAN_PACK,
  scanPackFor,
  unpackScanPack,
  VC_REDIST_URL,
  vcRuntimeMissing,
} from '../src/server/books/scanpack.ts';

// Small packages matching the real layout (ocr/ppocr, diagram/cdn), served from a local server
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-scanpack-'));
const zips: Record<string, Buffer> = {};
let server: http.Server;
let base = '';

function makeZip(name: string, parts: string[]): void {
  const src = path.join(root, `src-${name}`);
  for (const p of parts) {
    fs.mkdirSync(path.join(src, p), { recursive: true });
    fs.writeFileSync(path.join(src, p, 'file.txt'), p);
  }
  const zip = path.join(root, `${name}.zip`);
  execFileSync(sevenZipPath(), ['a', '-tzip', zip, '*'], { cwd: src, stdio: 'ignore', windowsHide: true });
  zips[name] = fs.readFileSync(zip);
}
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const appDir = (n: string) => fs.mkdtempSync(path.join(root, `app-${n}-`));
const never = () => new AbortController().signal;

beforeAll(async () => {
  makeZip('good', ['ocr/ppocr', 'diagram/cdn']);
  makeZip('half', ['ocr/ppocr']);
  server = http.createServer((req, res) => {
    const z = zips[path.basename(req.url ?? '', '.zip')];
    if (!z) return void res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': z.length }).end(z);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('πακέτο σκαναρισμένων βιβλίων', () => {
  it('κατεβαίνει, ελέγχεται και ανοίγει στη θέση του (αντικαθιστά τον παλιό φάκελο, σβήνει τα προσωρινά)', async () => {
    const dir = appDir('ok');
    fs.mkdirSync(path.join(dir, 'ocr', 'ppocr'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'ocr', 'ppocr', 'old.txt'), 'old');
    fs.writeFileSync(path.join(dir, 'ocr', 'vlm.json'), '{}'); // another package in the same folder: stays
    let got = 0;
    const zip = await fetchScanPack({ url: `${base}/good.zip`, bytes: zips.good.length, sha256: sha(zips.good) }, dir, (g) => (got = g), never());
    expect(got).toBe(zips.good.length);
    unpackScanPack(zip, dir);
    expect(fs.readFileSync(path.join(dir, 'ocr', 'ppocr', 'file.txt'), 'utf8')).toBe('ocr/ppocr');
    expect(fs.readFileSync(path.join(dir, 'diagram', 'cdn', 'file.txt'), 'utf8')).toBe('diagram/cdn');
    expect(fs.existsSync(path.join(dir, 'ocr', 'ppocr', 'old.txt'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'ocr', 'vlm.json'))).toBe(true);
    expect(fs.existsSync(zip)).toBe(false);
    expect(fs.existsSync(path.join(dir, '_scanpack'))).toBe(false);
  });

  it('λάθος SHA-256: σφάλμα, τίποτα δεν εγκαθίσταται και το αρχείο σβήνεται', async () => {
    const dir = appDir('sha');
    await expect(fetchScanPack({ url: `${base}/good.zip`, bytes: zips.good.length, sha256: '0'.repeat(64) }, dir, () => {}, never())).rejects.toThrow(/SHA-256/);
    expect(fs.readdirSync(path.join(dir, '_downloads'))).toEqual([]);
    expect(fs.existsSync(path.join(dir, 'ocr'))).toBe(false);
  });

  it('μοντέλο διάταξης σελίδας μόνο του: ελέγχεται (SHA-256) και μπαίνει στη θέση του· με λάθος SHA-256 τίποτα', async () => {
    const dir = appDir('layout');
    const file = path.join(dir, 'ocr', 'layout', 'pp_doclayout_s.onnx');
    await expect(installLayoutModel({ url: `${base}/good.zip`, bytes: zips.good.length, sha256: '0'.repeat(64) }, dir, file, () => {}, never())).rejects.toThrow(/SHA-256/);
    expect(fs.existsSync(file)).toBe(false);
    await installLayoutModel({ url: `${base}/good.zip`, bytes: zips.good.length, sha256: sha(zips.good) }, dir, file, () => {}, never());
    expect(sha(fs.readFileSync(file))).toBe(sha(zips.good));
    expect(fs.readdirSync(path.join(dir, '_downloads'))).toEqual([]);
    expect(LAYOUT_MODEL.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('πακέτο χωρίς έναν από τους φακέλους: σφάλμα, ο υπάρχων φάκελος μένει ως έχει', async () => {
    const dir = appDir('half');
    fs.mkdirSync(path.join(dir, 'ocr', 'ppocr'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'ocr', 'ppocr', 'old.txt'), 'old');
    const zip = await fetchScanPack({ url: `${base}/half.zip`, bytes: zips.half.length, sha256: sha(zips.half) }, dir, () => {}, never());
    expect(() => unpackScanPack(zip, dir)).toThrow(/diagram\/cdn/);
    expect(fs.existsSync(path.join(dir, 'ocr', 'ppocr', 'old.txt'))).toBe(true);
    expect(fs.existsSync(zip)).toBe(false);
  });

  it('Visual C++ Redistributable: ποια αρχεία λείπουν', () => {
    const system32 = appDir('sys');
    fs.writeFileSync(path.join(system32, 'msvcp140.dll'), '');
    fs.writeFileSync(path.join(system32, 'vcruntime140.dll'), '');
    expect(vcRuntimeMissing(system32, 'win32')).toEqual(['msvcp140_1.dll', 'msvcp140_atomic_wait.dll', 'vcruntime140_1.dll']);
  });

  it('Visual C++ Redistributable: εκτός Windows κανένας έλεγχος', () => {
    const empty = appDir('sys-posix');
    expect(vcRuntimeMissing(empty, 'win32')).toHaveLength(5);
    expect(vcRuntimeMissing(empty, 'linux')).toEqual([]);
    expect(vcRuntimeMissing(empty, 'darwin')).toEqual([]);
  });
});

describe('πακέτο ανά λειτουργικό', () => {
  it('Windows x64, Linux x64/arm64 και macOS arm64 έχουν αρχείο για λήψη· Intel macOS / άλλα μένουν null', () => {
    expect(packTarget('linux', 'x64')).toBe('linux-x64');
    expect(scanPackFor('win32-x64', '')).toEqual(SCAN_PACK);
    expect(SCAN_PACK.url).toMatch(/\/Ruru-Chess-Scan-Pack-win-x64\.zip$/);
    for (const t of ['linux-x64', 'linux-arm64', 'darwin-arm64'] as const) {
      const p = scanPackFor(t, '');
      expect(p, t).not.toBeNull();
      expect(p!.url, t).toMatch(new RegExp(`/Ruru-Chess-Scan-Pack-${t}\\.zip$`));
      expect(p!.bytes, t).toBeGreaterThan(30_000_000);
      expect(p!.sha256, t).toMatch(/^[a-f0-9]{64}$/);
    }
    for (const t of ['darwin-x64', 'win32-arm64', 'freebsd-x64']) expect(scanPackFor(t, ''), t).toBeNull();
  });

  it('KNIGHTBASE_SCANPACK_URL: άλλη διεύθυνση για όποιο λειτουργικό έχει πακέτο (ίδιο μέγεθος και SHA-256)', () => {
    expect(scanPackFor('win32-x64', 'http://127.0.0.1:9/p.zip')).toEqual({ ...SCAN_PACK, url: 'http://127.0.0.1:9/p.zip' });
    expect(scanPackFor('linux-x64', 'http://127.0.0.1:9/p.zip')).toEqual({ ...scanPackFor('linux-x64', '')!, url: 'http://127.0.0.1:9/p.zip' });
    expect(scanPackFor('darwin-x64', 'http://127.0.0.1:9/p.zip')).toBeNull();
  });

  it('βιβλιοθήκες του αναγνώστη: .node, .so, .so.N, .dylib, μόνο κανονικά αρχεία', () => {
    const dir = appDir('native');
    const bin = (p: string) => path.join(dir, 'node_modules', 'onnxruntime-node', 'bin', 'napi-v6', p);
    const files = [bin('linux/x64/onnxruntime_binding.node'), bin('linux/x64/libonnxruntime.so.1'), bin('linux/x64/libonnxruntime.so'), bin('darwin/arm64/libonnxruntime.1.31.1.dylib')];
    const other = [bin('win32/x64/onnxruntime.dll'), path.join(dir, 'models', 'det.onnx'), path.join(dir, 'ppocr.json'), path.join(dir, 'notes.so.txt')];
    for (const f of [...files, ...other]) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, 'x');
    }
    // symlink (on macOS libonnxruntime.1.dylib -> libonnxruntime.1.31.1.dylib): skipped; on Windows without symlink privileges, simply absent
    try {
      fs.symlinkSync('libonnxruntime.1.31.1.dylib', bin('darwin/arm64/libonnxruntime.1.dylib'));
    } catch {
      // (Windows without Developer Mode)
    }
    expect(nativeFiles(dir)).toEqual([...files].sort());
    expect(nativeFiles(path.join(dir, 'missing'))).toEqual([]);
  });

  it.runIf(process.platform !== 'win32')('Linux / macOS: οι βιβλιοθήκες παίρνουν δικαίωμα εκτέλεσης, τα άλλα αρχεία όχι', () => {
    const dir = appDir('chmod');
    const lib = path.join(dir, 'bin', 'onnxruntime_binding.node');
    const json = path.join(dir, 'ppocr.json');
    fs.mkdirSync(path.dirname(lib), { recursive: true });
    fs.writeFileSync(lib, 'x', { mode: 0o644 });
    fs.writeFileSync(json, '{}', { mode: 0o644 });
    prepareNative(dir, process.platform);
    expect(fs.statSync(lib).mode & 0o777).toBe(0o755);
    expect(fs.statSync(json).mode & 0o777).toBe(0o644);
  });
});

describe('API του πακέτου ανά λειτουργικό', () => {
  const servers: http.Server[] = [];
  const env = { ppocr: process.env.KNIGHTBASE_PPOCR_DIR, cdn: process.env.KNIGHTBASE_CDN_DIR };
  beforeAll(() => {
    // (no installed packages: empty folders)
    process.env.KNIGHTBASE_PPOCR_DIR = appDir('no-ppocr');
    process.env.KNIGHTBASE_CDN_DIR = appDir('no-cdn');
  });
  afterAll(() => {
    for (const s of servers) s.close();
    for (const [k, v] of [['KNIGHTBASE_PPOCR_DIR', env.ppocr], ['KNIGHTBASE_CDN_DIR', env.cdn]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  const serve = async (platform: NodeJS.Platform, arch: string) => {
    const r = new Router();
    registerScanPack(r, platform, arch);
    const s = await r.listen(0, '127.0.0.1');
    servers.push(s);
    return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  };

  it('χωρίς αρχείο για το λειτουργικό (π.χ. darwin-x64): καθαρή κατάσταση, χωρίς VC++, η λήψη αρνείται χωρίς δίκτυο', async () => {
    const url = await serve('darwin', 'x64');
    const info = (await (await fetch(`${url}/api/book/scanpack`)).json()) as Record<string, unknown>;
    expect(info).toMatchObject({ supported: false, installed: false, target: 'darwin-x64', bytes: 0, vcRedistUrl: null, state: null });
    const res = await fetch(`${url}/api/book/scanpack/install`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(res.status).toBe(409);
    const { error } = (await res.json()) as { error: string };
    expect(error).toContain('darwin-x64');
    expect(error).not.toMatch(/Windows|Visual C\+\+/);
  });

  it('Linux x64/arm64 και macOS arm64: διαθέσιμα για λήψη, χωρίς VC++ (μόνο η κατάσταση, καμία λήψη)', async () => {
    for (const [platform, arch] of [['linux', 'x64'], ['linux', 'arm64'], ['darwin', 'arm64']] as const) {
      const target = `${platform}-${arch}`;
      const url = await serve(platform, arch);
      const info = (await (await fetch(`${url}/api/book/scanpack`)).json()) as Record<string, unknown>;
      expect(info).toMatchObject({ supported: true, installed: false, target, bytes: scanPackFor(target, '')!.bytes, vcRedistUrl: null, state: null });
    }
  });

  it('Windows x64: όπως πριν (μόνο η κατάσταση, καμία λήψη)', async () => {
    const url = await serve('win32', 'x64');
    const info = (await (await fetch(`${url}/api/book/scanpack`)).json()) as Record<string, unknown>;
    expect(info).toMatchObject({ supported: true, installed: false, target: 'win32-x64', bytes: SCAN_PACK.bytes, vcRedistUrl: VC_REDIST_URL, state: null });
  });
});
