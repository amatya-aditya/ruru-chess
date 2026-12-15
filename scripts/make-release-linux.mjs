// Linux distribution: release/ruru-linux/Ruru-Chess-Linux-<arch>.AppImage and Ruru-Chess-Linux-<arch>.deb
// (Electron + bundled Node 24 + 7za + hicolor icons + .desktop). Like make-release.mjs / make-release-mac.mjs:
// app only, no databases, settings, dev notes, or git history; unversioned filename; without pre-filled
// PRIVACY.md / TERMS.md only with --draft (into release/ruru-linux-draft).
// Runs on Linux only (tar, dpkg-deb, appimagetool 1.9.1 with SHA-256 verification).
// Usage: node scripts/make-release-linux.mjs [--draft] [--arch x64|arm64]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  APPIMAGETOOL,
  PKG_NAME,
  appImageName,
  appRunScript,
  debControl,
  debLauncherScript,
  debName,
  debPostInst,
  debPostRm,
  desktopEntry,
  elfArch,
  findBanned,
  icoPngFrames,
  linuxNodeTarball,
  sha256From,
  thirdPartyNotices,
  walkFiles,
} from './linux-release-lib.mjs';

/** Node version bundled with the app (same as Windows & macOS). */
const NODE_VERSION = '24.22.1';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const argv = process.argv.slice(2);
const draft = argv.includes('--draft');
const arch = argv.includes('--arch') ? argv[argv.indexOf('--arch') + 1] : process.arch;
const APPIMAGE = appImageName(arch);
const DEB = debName(arch);
if (process.platform !== 'linux') throw new Error('Τα πακέτα Linux φτιάχνονται μόνο σε Linux (dpkg-deb, appimagetool).');
if (!draft && ['PRIVACY.md', 'TERMS.md'].some((f) => /\[(CONTROLLER|EMAIL)\]/.test(fs.readFileSync(path.join(root, f), 'utf8'))))
  throw new Error('Το PRIVACY.md ή το TERMS.md δεν έχει υπεύθυνο / email. Συμπλήρωσέ το, ή --draft για δοκιμή που δεν δημοσιεύεται.');

const outDir = path.join(root, 'release', draft ? 'ruru-linux-draft' : 'ruru-linux');
const stage = path.join(outDir, `_stage-${arch}`);
const runtimeDir = path.join(stage, 'runtime');
const appDir = path.join(stage, 'AppDir');
const debDir = path.join(stage, 'debroot');
const tools = path.join(root, '.tools');
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...opts });

const electronDist = path.join(root, 'node_modules', 'electron', 'dist');
const electronBin = path.join(electronDist, 'electron');
if (!fs.existsSync(electronBin)) throw new Error('Λείπει το node_modules/electron/dist/electron (τρέξε npm ci ή node node_modules/electron/install.js).');
const detectedArch = elfArch(fs.readFileSync(electronBin).subarray(0, 64));
if (detectedArch !== arch)
  throw new Error(`Το Electron του node_modules είναι για ${detectedArch ?? 'άγνωστη αρχιτεκτονική'}, όχι για ${arch}.`);

/** Node for Linux from nodejs.org (cached once, verified against SHASUMS256.txt): bin/node and LICENSE. */
async function ensureNode() {
  const file = linuxNodeTarball(NODE_VERSION, arch);
  const name = file.replace(/\.tar\.gz$/, '');
  const dir = path.join(tools, name);
  if (fs.existsSync(path.join(dir, 'bin', 'node'))) return dir;
  const base = `https://nodejs.org/dist/v${NODE_VERSION}/`;
  console.log(`Λήψη του Node ${NODE_VERSION} (linux-${arch})…`);
  const sumsRes = await fetch(base + 'SHASUMS256.txt');
  if (!sumsRes.ok) throw new Error(`Λήψη του SHASUMS256.txt: ${sumsRes.status}`);
  const expected = sha256From(await sumsRes.text(), file);
  if (!expected) throw new Error(`Δεν βρέθηκε το ${file} στο SHASUMS256.txt`);
  const res = await fetch(base + file);
  if (!res.ok) throw new Error(`Λήψη του Node: ${res.status}`);
  const tgz = Buffer.from(await res.arrayBuffer());
  if (sha256(tgz) !== expected) throw new Error(`Λάθος SHA-256 για το ${file}`);
  const dl = path.join(tools, 'dl-node');
  fs.mkdirSync(dl, { recursive: true });
  fs.writeFileSync(path.join(dl, file), tgz);
  run('tar', ['-xzf', path.join(dl, file), '-C', tools, `${name}/bin/node`, `${name}/LICENSE`]);
  return dir;
}

/** Official appimagetool 1.9.1 (cached once, with pinned SHA-256). */
async function ensureAppImageTool() {
  const spec = APPIMAGETOOL[arch];
  const file = path.join(tools, 'appimagetool', spec.file);
  if (fs.existsSync(file) && sha256(fs.readFileSync(file)) === spec.sha256) {
    fs.chmodSync(file, 0o755);
    return file;
  }
  console.log(`Λήψη του ${spec.file}…`);
  const res = await fetch(spec.url);
  if (!res.ok) throw new Error(`Λήψη του appimagetool: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha256(buf) !== spec.sha256) throw new Error(`Λάθος SHA-256 για το ${spec.file}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
  fs.chmodSync(file, 0o755);
  return file;
}

/** Calculates directory size in KiB for the .deb Installed-Size field. */
function dirSizeKb(dir) {
  let bytes = 0;
  for (const f of walkFiles(dir)) {
    const st = fs.lstatSync(f);
    if (st.isFile()) bytes += st.size;
  }
  return Math.max(1, Math.ceil(bytes / 1024));
}

console.log('Χτίσιμο περιβάλλοντος…');
execSync('npm run build', { cwd: root, stdio: 'inherit' });

fs.rmSync(stage, { recursive: true, force: true });
for (const f of [APPIMAGE, DEB, 'SHA256SUMS.txt']) fs.rmSync(path.join(outDir, f), { force: true });
fs.mkdirSync(runtimeDir, { recursive: true });

// 1. Electron runtime (preserving .so library symlinks)
fs.cpSync(electronDist, runtimeDir, { recursive: true, verbatimSymlinks: true });
fs.renameSync(path.join(runtimeDir, 'electron'), path.join(runtimeDir, PKG_NAME));
fs.chmodSync(path.join(runtimeDir, PKG_NAME), 0o755);
fs.rmSync(path.join(runtimeDir, 'resources', 'default_app.asar'), { force: true });

// 2. App in resources/app (= server APP_ROOT): full source code (GPL) + runtime node_modules + Node 24
const app = path.join(runtimeDir, 'resources', 'app');
fs.mkdirSync(app, { recursive: true });
const copy = (rel) => {
  const from = path.join(root, rel);
  if (!fs.existsSync(from)) throw new Error(`Λείπει: ${rel}`);
  fs.cpSync(from, path.join(app, rel), { recursive: true });
};
fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ ...pkg, main: 'electron/main.cjs' }, null, 2) + '\n');
for (const f of [
  'package-lock.json',
  'index.html',
  'vite.config.ts',
  'tsconfig.json',
  'CREDITS.md',
  'LICENSE',
  'PRIVACY.md',
  'TERMS.md',
  'electron/main.cjs',
  'scripts/make-release-linux.mjs',
  'scripts/linux-release-lib.mjs',
  'scripts/mac-release-lib.mjs',
])
  copy(f);
for (const d of ['src', 'public', 'dist/web', 'licenses']) copy(d);
fs.writeFileSync(path.join(app, 'THIRD-PARTY-LICENSES.txt'), thirdPartyNotices(root, pkg, electronDist));
fs.copyFileSync(path.join(electronDist, 'LICENSE'), path.join(app, 'LICENSE.electron.txt'));
fs.copyFileSync(path.join(electronDist, 'LICENSES.chromium.html'), path.join(app, 'LICENSES.chromium.html'));

// Only what the server needs on Linux: arch-specific 7za (executable), ts-fsrs, pdfjs-dist
for (const f of ['index.js', 'index.d.ts', 'package.json', 'LICENSE.txt', `linux/${arch}/7za`]) copy(`node_modules/7zip-bin/${f}`);
const sevenZa = path.join(app, 'node_modules', '7zip-bin', 'linux', arch, '7za');
fs.chmodSync(sevenZa, 0o755);
for (const f of ['package.json', 'LICENSE', 'dist/index.mjs', 'dist/index.cjs', 'dist/index.d.ts']) copy(`node_modules/ts-fsrs/${f}`);
for (const f of ['package.json', 'LICENSE', 'legacy/build/pdf.mjs', 'legacy/build/pdf.worker.mjs', 'legacy/image_decoders/pdf.image_decoders.mjs', 'cmaps', 'standard_fonts', 'wasm'])
  copy(`node_modules/pdfjs-dist/${f}`);

const nodeDir = await ensureNode();
const nodeBin = path.join(app, 'node', 'bin', 'node');
fs.mkdirSync(path.dirname(nodeBin), { recursive: true });
fs.copyFileSync(path.join(nodeDir, 'bin', 'node'), nodeBin);
fs.chmodSync(nodeBin, 0o755);
fs.copyFileSync(path.join(nodeDir, 'LICENSE'), path.join(app, 'node', 'LICENSE'));

// Check: nothing personal or internal in the package
const runtimeFiles = walkFiles(runtimeDir);
const bad = findBanned(runtimeFiles);
if (bad.length) throw new Error(`Προσωπικά αρχεία στο πακέτο: ${bad.join(', ')}`);

// hicolor icons (16..256 px) from the PNG frames of Ruru.ico
const iconFrames = icoPngFrames(fs.readFileSync(path.join(root, 'Ruru.ico')));
const mainIcon = iconFrames[iconFrames.length - 1];
if (!mainIcon) throw new Error('Δεν βρέθηκαν PNG frames στο Ruru.ico');

function writeIcons(shareDir) {
  for (const f of iconFrames) {
    const dir = path.join(shareDir, 'icons', 'hicolor', `${f.width}x${f.width}`, 'apps');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${PKG_NAME}.png`), f.png);
  }
}

// 3. .AppImage
console.log(`Δημιουργία ${APPIMAGE}…`);
const appImageTool = await ensureAppImageTool();
fs.mkdirSync(path.join(appDir, 'usr', 'lib'), { recursive: true });
fs.mkdirSync(path.join(appDir, 'usr', 'bin'), { recursive: true });
fs.cpSync(runtimeDir, path.join(appDir, 'usr', 'lib', PKG_NAME), { recursive: true, verbatimSymlinks: true });
fs.symlinkSync(`../lib/${PKG_NAME}/${PKG_NAME}`, path.join(appDir, 'usr', 'bin', PKG_NAME));
const appRunPath = path.join(appDir, 'AppRun');
fs.writeFileSync(appRunPath, appRunScript());
fs.chmodSync(appRunPath, 0o755);
fs.writeFileSync(path.join(appDir, `${PKG_NAME}.desktop`), desktopEntry({ exec: `${PKG_NAME} %U` }));
fs.writeFileSync(path.join(appDir, `${PKG_NAME}.png`), mainIcon.png);
fs.symlinkSync(`${PKG_NAME}.png`, path.join(appDir, '.DirIcon'));
writeIcons(path.join(appDir, 'usr', 'share'));

const appImageOut = path.join(outDir, APPIMAGE);
run(appImageTool, ['--no-appstream', appDir, appImageOut], {
  env: { ...process.env, APPIMAGE_EXTRACT_AND_RUN: '1', ARCH: APPIMAGETOOL[arch].arch },
});
fs.chmodSync(appImageOut, 0o755);

// 4. .deb
console.log(`Δημιουργία ${DEB}…`);
fs.mkdirSync(path.join(debDir, 'opt'), { recursive: true });
fs.mkdirSync(path.join(debDir, 'usr', 'bin'), { recursive: true });
fs.mkdirSync(path.join(debDir, 'usr', 'share', 'applications'), { recursive: true });
fs.mkdirSync(path.join(debDir, 'DEBIAN'), { recursive: true });
fs.cpSync(runtimeDir, path.join(debDir, 'opt', PKG_NAME), { recursive: true, verbatimSymlinks: true });
const launcherPath = path.join(debDir, 'usr', 'bin', PKG_NAME);
fs.writeFileSync(launcherPath, debLauncherScript());
fs.chmodSync(launcherPath, 0o755);
fs.writeFileSync(path.join(debDir, 'usr', 'share', 'applications', `${PKG_NAME}.desktop`), desktopEntry({ exec: `/usr/bin/${PKG_NAME} %U` }));
writeIcons(path.join(debDir, 'usr', 'share'));

const installedSizeKb = dirSizeKb(path.join(debDir, 'opt')) + dirSizeKb(path.join(debDir, 'usr'));
fs.writeFileSync(path.join(debDir, 'DEBIAN', 'control'), debControl({ version: pkg.version, arch, installedSizeKb, homepage: pkg.homepage }));
for (const [name, content] of [
  ['postinst', debPostInst()],
  ['postrm', debPostRm()],
]) {
  const p = path.join(debDir, 'DEBIAN', name);
  fs.writeFileSync(p, content);
  fs.chmodSync(p, 0o755);
}

const debOut = path.join(outDir, DEB);
run('dpkg-deb', ['--build', '--root-owner-group', debDir, debOut]);

// Clean up staging directory and SHA256SUMS.txt
fs.rmSync(stage, { recursive: true, force: true });
const artifacts = fs.readdirSync(outDir).filter((f) => /^Ruru-Chess-Linux-(x64|arm64)\.(AppImage|deb)$/.test(f)).sort();
fs.writeFileSync(path.join(outDir, 'SHA256SUMS.txt'), artifacts.map((f) => `${sha256(fs.readFileSync(path.join(outDir, f)))}  ${f}`).join('\n') + '\n');
console.log(
  `Έτοιμο:\n  ${path.relative(root, appImageOut)} (${(fs.statSync(appImageOut).size / 1e6).toFixed(1)} MB)\n  ${path.relative(root, debOut)} (${(fs.statSync(debOut).size / 1e6).toFixed(1)} MB)\n  (${runtimeFiles.length} αρχεία runtime)`,
);
