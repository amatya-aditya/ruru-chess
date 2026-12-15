// Pure helper functions for scripts/make-release-mac.mjs: they do not run macOS tools (ditto, sips,
// codesign, hdiutil), so they can also be covered by unit tests on Windows / Linux (tests/macRelease.test.ts).
import fs from 'node:fs';
import path from 'node:path';

export const APP_NAME = 'Ruru Chess';
export const BUNDLE_ID = 'com.ruruchess.ruru';
export const MIN_MACOS = '12.0';
export const ARCHS = ['arm64', 'x64'];

/** The .dmg filename without version (as on Windows), so .../releases/latest/download/<name> always points to the latest release. */
export function dmgName(arch) {
  if (!ARCHS.includes(arch)) throw new Error(`Άγνωστη αρχιτεκτονική «${arch}» (arm64 ή x64)`);
  return `Ruru-Chess-macOS-${arch}.dmg`;
}

/** Node archive filename for macOS on nodejs.org (same architecture names as process.arch). */
export function nodeTarball(version, arch) {
  if (!ARCHS.includes(arch)) throw new Error(`Άγνωστη αρχιτεκτονική «${arch}» (arm64 ή x64)`);
  return `node-v${version}-darwin-${arch}.tar.gz`;
}

/** SHA-256 of a file from nodejs.org SHASUMS256.txt, or null. */
export function sha256From(sums, file) {
  const line = sums.split('\n').map((l) => l.trim()).find((l) => l.endsWith(`  ${file}`));
  const sha = line?.split(/\s+/)[0];
  return sha && /^[a-f0-9]{64}$/.test(sha) ? sha : null;
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Width / height of a PNG (from IHDR), or null if not a PNG. */
export function pngSize(buf) {
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIG)) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** PNG frames of an .ico file (BMP frames are skipped), from smallest to largest. */
export function icoPngFrames(buf) {
  if (buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) throw new Error('Δεν είναι αρχείο .ico');
  const frames = [];
  for (let i = 0; i < buf.readUInt16LE(4); i++) {
    const o = 6 + 16 * i;
    if (o + 16 > buf.length) break;
    const size = buf.readUInt32LE(o + 8);
    const off = buf.readUInt32LE(o + 12);
    if (off + size > buf.length) continue;
    const png = Buffer.from(buf.subarray(off, off + size));
    const dim = pngSize(png);
    if (dim && dim.width === dim.height) frames.push({ ...dim, png });
  }
  return frames.sort((a, b) => a.width - b.width);
}

/** Files of Ruru.iconset for iconutil: 16..512 px and their @2x variants (up to 1024 px). */
export const ICONSET = [16, 32, 128, 256, 512].flatMap((s) => [
  { name: `icon_${s}x${s}.png`, px: s },
  { name: `icon_${s}x${s}@2x.png`, px: s * 2 },
]);

/**
 * Determines the source image for each iconset file (`sources`: [{ width, file }], square): exact size unchanged,
 * otherwise downscale the next largest, otherwise upscale the largest.
 */
export function planIconset(sources) {
  if (!sources.length) throw new Error('Καμία εικόνα για το εικονίδιο');
  const sorted = [...sources].sort((a, b) => a.width - b.width);
  return ICONSET.map(({ name, px }) => {
    const from = sorted.find((s) => s.width >= px) ?? sorted[sorted.length - 1];
    return { name, px, from: from.file, resize: from.width !== px };
  });
}

const xmlEscape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Updates (or adds) string keys in the root <dict> of an XML Info.plist; nested <dict> blocks are left untouched.
 * A binary plist (bplist00) must first be converted to XML with `plutil -convert xml1`.
 */
export function patchInfoPlist(xml, values) {
  if (!/^\s*<\?xml/.test(xml) || !xml.includes('<plist')) throw new Error('Το Info.plist δεν είναι XML (πρώτα plutil -convert xml1)');
  const root = xml.indexOf('<dict>', xml.indexOf('<plist'));
  if (root < 0) throw new Error('Το Info.plist δεν έχει ριζικό <dict>');
  const tag = /<(\/?)([A-Za-z]+)[^>]*?(\/?)>/g;
  tag.lastIndex = root + '<dict>'.length;
  /** key → [start, end] of its value */
  const spans = new Map();
  let depth = 0;
  let key = null;
  let start = -1;
  let end = -1;
  for (let m; (m = tag.exec(xml)); ) {
    const [, close, name, self] = m;
    if (depth === 0) {
      if (close) {
        if (name === 'dict') {
          end = m.index;
          break;
        }
        continue;
      }
      if (name === 'key') {
        const k = xml.indexOf('</key>', tag.lastIndex);
        if (k < 0) break;
        key = xml.slice(tag.lastIndex, k);
        tag.lastIndex = k + '</key>'.length;
        continue;
      }
      start = m.index;
      if (self) spans.set(key, [start, tag.lastIndex]);
      else depth = 1;
    } else if (!self) {
      depth += close ? -1 : 1;
      if (depth === 0) spans.set(key, [start, tag.lastIndex]);
    }
  }
  if (end < 0) throw new Error('Το Info.plist δεν κλείνει σωστά');
  const edits = [];
  let added = '';
  for (const [k, v] of Object.entries(values)) {
    const value = `<string>${xmlEscape(v)}</string>`;
    const span = spans.get(xmlEscape(k));
    if (span) edits.push([span[0], span[1], value]);
    else added += `\t<key>${xmlEscape(k)}</key>\n\t${value}\n`;
  }
  let out = xml.slice(0, end) + added + xml.slice(end);
  // apply edits from end to start so offsets do not shift (all are before `end`)
  for (const [a, b, v] of edits.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + v + out.slice(b);
  return out;
}

/** Keys for the main Info.plist (Contents/Info.plist). Numeric version only ("3.3.0-beta" → "3.3.0"). */
export function mainPlistValues(version) {
  const v = String(version).split('-')[0];
  return {
    CFBundleName: APP_NAME,
    CFBundleDisplayName: APP_NAME,
    CFBundleIdentifier: BUNDLE_ID,
    CFBundleExecutable: APP_NAME,
    CFBundleIconFile: 'Ruru.icns',
    CFBundleShortVersionString: v,
    CFBundleVersion: v,
    LSMinimumSystemVersion: MIN_MACOS,
    NSMicrophoneUsageDescription: 'Ruru Chess uses the microphone only for voice chat when you play with a friend. / Το Ruru Chess χρησιμοποιεί το μικρόφωνο μόνο για τη φωνή όταν παίζεις με φίλο.',
    NSCameraUsageDescription: 'Ruru Chess uses the camera only for video when you play with a friend. / Το Ruru Chess χρησιμοποιεί την κάμερα μόνο για την εικόνα όταν παίζεις με φίλο.',
  };
}

/**
 * Keys for an "Electron Helper*.app": bundle ID and name only. The folder and binary remain "Electron Helper...",
 * because Electron looks them up that way (renaming them is optional, only for Activity Monitor).
 */
export function helperPlistValues(helperDir) {
  const m = /^Electron Helper(?: \((\w+)\))?\.app$/.exec(helperDir);
  if (!m) throw new Error(`Άγνωστος helper: ${helperDir}`);
  const name = `${APP_NAME} Helper${m[1] ? ` (${m[1]})` : ''}`;
  return { CFBundleIdentifier: `${BUNDLE_ID}.helper${m[1] ? `.${m[1]}` : ''}`, CFBundleName: name, CFBundleDisplayName: name };
}

/** Files never included in the bundle: dev notes, databases, and settings (stricter than Windows). */
export const BANNED = [
  /(^|[\\/])(HANDOFF|HANDOVER|NEXT_CHAT_PROMPT|FEATURES|RELEASE)\.md$/i,
  /\.(kbdb|skdb|pos|tree)$/i,
  /(^|[\\/])(library|settings|preset)\.json$/i,
  /(^|[\\/])\.env(\.|$)/i,
];
export const findBanned = (files) => files.filter((f) => BANNED.some((re) => re.test(f)));

/** All files in a directory (without following symlinks, e.g. inside .framework bundles). */
export const walkFiles = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]));

/** ΔΙΑΒΑΣΕ ΜΕ.txt / README.txt for the .dmg (LF). */
export function readmeText(lang, shown, arch) {
  const mac = arch === 'arm64' ? 'Apple Silicon (M1 και νεότερα)' : 'Intel';
  const macEn = arch === 'arm64' ? 'Apple Silicon (M1 or newer)' : 'Intel';
  const xattr = '    xattr -cr "/Applications/Ruru Chess.app"';
  const el = [
    `Ruru Chess ${shown} για macOS, ${mac} — βάση δεδομένων και ανάλυση σκακιού (δωρεάν, GPL-3.0-or-later με μέρη AGPL-3.0)`,
    '',
    'ΕΓΚΑΤΑΣΤΑΣΗ',
    '- Σύρε το «Ruru Chess» πάνω στον φάκελο Applications (Εφαρμογές). Χρειάζεται macOS 12 ή νεότερο.',
    '- Η εφαρμογή δεν είναι ακόμη υπογεγραμμένη από την Apple. Αν το macOS πει ότι «είναι κατεστραμμένη» ή ότι',
    '  «δεν μπορεί να ανοίξει», άνοιξε το Τερματικό (Terminal) και γράψε μία φορά:',
    xattr,
    '  και μετά άνοιξέ την κανονικά.',
    '- Ανοίγει στο δικό της παράθυρο (Electron), χωρίς εξωτερικό browser.',
    '',
    'ΠΡΩΤΗ ΦΟΡΑ',
    '- Μηχανή ανάλυσης: Ρυθμίσεις → Μηχανές → «Λήψη Stockfish» (ένα κλικ), ή δική σου μηχανή UCI.',
    '- Βάση αναφοράς: δεν περιλαμβάνεται. Άνοιξε δικά σου αρχεία PGN / ChessBase (.cbh, .cbv) / Scid, ή',
    '  Βιβλιοθήκη → «Βάση αναφοράς» για τη σελίδα της Lumbra’s Gigabase (© Michael Jansen, CC BY-NC 4.0,',
    '  μόνο μη εμπορική χρήση).',
    '- Οι βάσεις και οι ρυθμίσεις σου αποθηκεύονται στο Έγγραφα/Ruru (~/Documents/Ruru) και μένουν εκεί και',
    '  αν σβήσεις την εφαρμογή.',
    '',
    'ΑΠΟΡΡΗΤΟ',
    'Οι βάσεις σου μένουν στον υπολογιστή σου. Τι στέλνουν οι online λειτουργίες και πώς κλείνουν: PRIVACY.md.',
    '',
    'ΑΔΕΙΕΣ',
    'Μέσα στην εφαρμογή (δεξί κλικ → Εμφάνιση περιεχομένων πακέτου → Contents/Resources/app):',
    'Ruru Chess: GPL-3.0-or-later (LICENSE), με μέρη AGPL-3.0 (licenses/AGPL-3.0.txt). Ο κώδικας είναι στον φάκελο src.',
    'Χωρίς καμία εγγύηση. Node.js: node/LICENSE. Electron: LICENSE.electron.txt και LICENSES.chromium.html.',
    'Τα υπόλοιπα: CREDITS.md, THIRD-PARTY-LICENSES.txt και φάκελος licenses.',
    'Το Ruru Chess δεν σχετίζεται με την ChessBase GmbH, το Lichess, το Chess.com ή τη FIDE. Τα σήματα',
    'ανήκουν στους κατόχους τους.',
    '',
  ];
  const en = [
    `Ruru Chess ${shown} for macOS, ${macEn} — chess database and analysis (free, GPL-3.0-or-later with parts under AGPL-3.0)`,
    '',
    'INSTALLING',
    '- Drag “Ruru Chess” onto the Applications folder. Requires macOS 12 or newer.',
    '- The app is not signed by Apple yet. If macOS says it “is damaged” or “cannot be opened”, open Terminal',
    '  and type once:',
    xattr,
    '  then open it normally.',
    '- Opens in its own standalone window (Electron), no external browser needed.',
    '',
    'FIRST TIME',
    '- Analysis engine: Settings → Engines → “Download Stockfish” (one click), or add your own UCI engine.',
    '- Reference database: not included. Open your own PGN / ChessBase (.cbh, .cbv) / Scid files, or use',
    '  Library → “Reference database” for the page of Lumbra’s Gigabase (© Michael Jansen, CC BY-NC 4.0,',
    '  non-commercial use only).',
    '- Your databases and settings are stored in Documents/Ruru (~/Documents/Ruru) and stay there if you',
    '  delete the app.',
    '',
    'PRIVACY',
    'Your databases stay on your computer. What the online functions send and how to turn them off: PRIVACY.md.',
    '',
    'LICENSES',
    'Inside the app (right click → Show Package Contents → Contents/Resources/app):',
    'Ruru Chess: GPL-3.0-or-later (LICENSE), with parts under AGPL-3.0 (licenses/AGPL-3.0.txt). The source code is',
    'in the src folder. No warranty of any kind. Node.js: node/LICENSE. Electron: LICENSE.electron.txt and',
    'LICENSES.chromium.html. Everything else: CREDITS.md, THIRD-PARTY-LICENSES.txt and the licenses folder.',
    'Ruru Chess is not affiliated with ChessBase GmbH, Lichess, Chess.com or FIDE. Trademarks belong to',
    'their owners.',
    '',
  ];
  return (lang === 'el' ? el : en).join('\n');
}

/**
 * THIRD-PARTY-LICENSES.txt: notices from licenses/NOTICES.txt, license text of each runtime library
 * (required by MIT / ISC / Apache), and Electron. Same content as scripts/make-release.mjs.
 */
export function thirdPartyNotices(root, pkg, electronDist) {
  const notices = [];
  const seen = new Set();
  const visit = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    const dir = path.join(root, 'node_modules', name);
    if (!fs.existsSync(path.join(dir, 'package.json'))) return console.warn(`Άδεια: δεν βρέθηκε το ${name}`);
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const file = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
    const text = file ? fs.readFileSync(path.join(dir, file), 'utf8').trim() : `${meta.license ?? ''} — ${meta.homepage ?? ''}`;
    notices.push(`== ${name} ${meta.version} (${meta.license ?? '?'}) ==\n\n${text}\n`);
    for (const d of Object.keys(meta.dependencies ?? {})) visit(d);
  };
  for (const d of Object.keys(pkg.dependencies ?? {})) visit(d);
  const electronMeta = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'electron', 'package.json'), 'utf8'));
  const electronLic = fs.readFileSync(path.join(electronDist, 'LICENSE'), 'utf8').trim();
  notices.push(`== electron ${electronMeta.version} (${electronMeta.license ?? 'MIT'}) ==\n\n${electronLic}\n\nChromium & third-party notices: LICENSES.chromium.html\n`);
  notices.unshift(fs.readFileSync(path.join(root, 'licenses', 'NOTICES.txt'), 'utf8').replace(/\r\n/g, '\n'));
  return notices.join('\n');
}
