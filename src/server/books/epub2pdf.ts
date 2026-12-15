/**
 * Local, 100% offline conversion of DRM-free EPUB to clean, paginated digital PDF for Book Study.
 *
 * - Security: `safeZipName` only (zero zip-slip), strip `<script>`/`<iframe>`/`<object>`/`<embed>`/`<form>`/`on*`,
 *   block `javascript:`/`vbscript:` and external `http(s)://` resources, `javascript: false` in Electron.
 * - Figurine fonts: IDPF and Adobe font de-obfuscation support (`encryption.xml` + `dc:identifier`).
 * - Book pagination (A5 `148mm × 210mm`): tiny inline figurine images (`≤ 48×48`) stay `1.05em`;
 *   all other images (diagrams, covers, figures) are constrained with `max-width: 100%; max-height: 175mm; break-inside: avoid`.
 * - PDF engine: (1) Electron IPC (`printHtmlToPdf`), (2) fallback to local headless Edge/Chrome (`--print-to-pdf`).
 * - Disk cache by EPUB SHA-256 (+ version tag `v1`) in `appLocalDir()/cache/epub-pdf` (up to 20 files / 500 MB).
 */
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { DRM_MSG, drmOf, readPackage, resolveHref, safeZipName, tokens, Zip, type Package } from './epub.ts';
import { imageSize } from './imgdecode.ts';
import { findChromium } from '../desktop.ts';
import { appLocalDir } from '../rename.ts';
import { printHtmlToPdf } from '../window.ts';

const execFileAsync = promisify(execFile);

/** Formatting version for the cache key: bumping it invalidates old cached PDFs. */
export const EPUB_PDF_VERSION = 'v1';
const CACHE_MAX_FILES = 20;
const CACHE_MAX_BYTES = 500 * 1024 * 1024;
const RENDER_TIMEOUT_MS = 90_000;

const local = (name: string) => name.slice(name.lastIndexOf(':') + 1);
const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s: string) => escHtml(s).replace(/"/g, '&quot;');
const encodeRelPath = (zipPath: string) => zipPath.split('/').map(encodeURIComponent).join('/');

// ---------------------------------------------------------------------------
// IDPF & Adobe font de-obfuscation

export type ObfuscationAlg = 'idpf' | 'adobe';

const IDPF_ALG = 'http://www.idpf.org/2008/embedding';
const ADOBE_ALG = 'http://ns.adobe.com/pdf/enc#RC';

/** Map of `zipPath → 'idpf' | 'adobe'` from `META-INF/encryption.xml`. */
export function obfuscatedFonts(zip: Zip): Map<string, ObfuscationAlg> {
  const out = new Map<string, ObfuscationAlg>();
  const xml = zip.has('META-INF/encryption.xml') ? zip.text('META-INF/encryption.xml') : null;
  if (!xml) return out;
  let alg: ObfuscationAlg | null = null;
  for (const t of tokens(xml)) {
    if (t.t === 'open') {
      const n = local(t.name);
      if (n === 'encrypteddata') alg = null;
      else if (n === 'encryptionmethod') {
        const a = (t.attrs.algorithm ?? '').trim();
        alg = a === IDPF_ALG ? 'idpf' : a === ADOBE_ALG ? 'adobe' : null;
      } else if (n === 'cipherreference' && alg) {
        const uri = resolveHref('', t.attrs.uri ?? '') ?? t.attrs.uri ?? '';
        if (uri && safeZipName(uri)) out.set(uri, alg);
      }
    } else if (t.t === 'close' && local(t.name) === 'encrypteddata') {
      alg = null;
    }
  }
  return out;
}

/** De-obfuscate font (IDPF: XOR 1040 bytes with SHA-1; Adobe: XOR 1024 bytes with 16-byte UUID). */
export function deobfuscateFont(bytes: Buffer, alg: ObfuscationAlg, uniqueId?: string, identifiers: string[] = []): Buffer {
  const out = Buffer.from(bytes);
  if (alg === 'idpf') {
    const id = (uniqueId ?? identifiers[0] ?? '').replace(/\s+/g, '');
    if (!id) return out;
    const key = crypto.createHash('sha1').update(id, 'utf8').digest();
    const n = Math.min(1040, out.length);
    for (let i = 0; i < n; i++) out[i] ^= key[i % key.length];
    return out;
  }
  const cand = [uniqueId, ...identifiers].find((s) => s && s.replace(/^urn:uuid:/i, '').replace(/[^0-9a-f]/gi, '').length >= 32);
  if (!cand) return out;
  const hex = cand.replace(/^urn:uuid:/i, '').replace(/[^0-9a-f]/gi, '').slice(0, 32);
  const key = Buffer.from(hex, 'hex');
  if (key.length !== 16) return out;
  const n = Math.min(1024, out.length);
  for (let i = 0; i < n; i++) out[i] ^= key[i % 16];
  return out;
}

// ---------------------------------------------------------------------------
// HTML & CSS sanitization and printable document assembly

const SAFE_ASSET_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ttf', '.otf', '.woff', '.woff2']);
const BLOCKED_SUBTREE = new Set([
  'script', 'iframe', 'object', 'embed', 'form', 'head', 'title', 'style', 'link', 'meta', 'base',
  'noscript', 'template', 'applet', 'foreignobject', 'animate', 'set', 'audio', 'video', 'input', 'button', 'select', 'textarea',
]);
const ALLOWED_TAGS = new Set([
  'div', 'p', 'span', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'b', 'strong', 'i', 'em', 'u', 's', 'del', 'ins', 'sub', 'sup', 'small', 'big', 'mark', 'abbr', 'cite', 'code', 'pre',
  'blockquote', 'q', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
  'figure', 'figcaption', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav', 'center', 'address',
  'a', 'img', 'svg', 'g', 'image',
]);
const SELF_CLOSING = new Set(['br', 'hr', 'img', 'col']);
const ALLOWED_ATTRS = new Set(['id', 'class', 'dir', 'lang', 'align', 'valign', 'colspan', 'rowspan', 'alt', 'viewbox', 'preserveaspectratio']);
const ATTR_CASE: Record<string, string> = { viewbox: 'viewBox', preserveaspectratio: 'preserveAspectRatio' };
const UNSAFE_URL_RE = /^(?:javascript|vbscript|data|http|https|mailto|tel):|^\/\//i;

function sanitizeCssUrls(raw: string, baseHref: string, zip: Zip): string {
  if (/expression\s*\(|-moz-binding|behavior\s*:/i.test(raw)) return '';
  return raw.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)/gi, (_m, a: string | undefined, b: string | undefined, c: string | undefined) => {
    const u = (a ?? b ?? c ?? '').trim();
    if (!u || UNSAFE_URL_RE.test(u)) return 'none';
    const resolved = resolveHref(baseHref, u);
    if (!resolved || !safeZipName(resolved) || !zip.has(resolved) || !SAFE_ASSET_EXT.has(path.posix.extname(resolved).toLowerCase())) return 'none';
    return `url("assets/${encodeRelPath(resolved)}")`;
  });
}

function sanitizeInlineStyle(raw: string, baseHref: string, zip: Zip): string {
  const out: string[] = [];
  for (const part of raw.split(';')) {
    const c = part.indexOf(':');
    if (c < 0) continue;
    const k = part.slice(0, c).trim().toLowerCase();
    const v = part.slice(c + 1).trim();
    if (!/^[a-z-]+$/.test(k) || !v) continue;
    if (k === 'position' && /^(?:fixed|sticky)\b/i.test(v)) continue;
    if (k === 'behavior' || k === '-moz-binding') continue;
    const clean = sanitizeCssUrls(v, baseHref, zip).trim();
    if (clean) out.push(`${k}: ${clean}`);
  }
  return out.join('; ');
}

/** Sanitize EPUB stylesheet: no `@import`, external `url(...)`, `@page` (to preserve our A5 layout), or `position: fixed`. */
export function sanitizePrintCss(rawCss: string, cssHref: string, zip: Zip): string {
  const s = rawCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import\b[^;]*;?/gi, '');
  const out: string[] = [];
  let i = 0;
  const findClose = (from: number) => {
    let depth = 0;
    for (let j = from; j < s.length; j++) {
      if (s[j] === '{') depth++;
      else if (s[j] === '}' && --depth === 0) return j;
    }
    return s.length;
  };
  while (i < s.length) {
    const open = s.indexOf('{', i);
    const semi = s.indexOf(';', i);
    if (semi >= 0 && (open < 0 || semi < open)) {
      i = semi + 1;
      continue;
    }
    if (open < 0) break;
    const head = s.slice(i, open).trim();
    const close = findClose(open);
    const body = s.slice(open + 1, close);
    i = close + 1;
    if (!head) continue;
    if (head.startsWith('@')) {
      if (/^@media\b/i.test(head)) {
        const inner = sanitizePrintCss(body, cssHref, zip);
        if (inner.trim()) out.push(`${head} {\n${inner}\n}`);
      } else if (/^@font-face\b/i.test(head)) {
        const decls: string[] = [];
        for (const d of body.split(';')) {
          const c = d.indexOf(':');
          if (c < 0) continue;
          const k = d.slice(0, c).trim().toLowerCase();
          const v = sanitizeCssUrls(d.slice(c + 1).trim(), cssHref, zip).trim();
          if (/^[a-z-]+$/.test(k) && v && !(k === 'src' && v === 'none')) decls.push(`${k}: ${v}`);
        }
        if (decls.some((d) => d.startsWith('src:'))) out.push(`@font-face { ${decls.join('; ')}; }`);
      }
      continue;
    }
    const isRoot = /(?:^|,)\s*(?:html|body|:root)(?:\s*,|$)/i.test(head);
    const decls: string[] = [];
    for (const d of body.split(';')) {
      const c = d.indexOf(':');
      if (c < 0) continue;
      const k = d.slice(0, c).trim().toLowerCase();
      const rawV = d.slice(c + 1).trim();
      if (!/^[a-z-]+$/.test(k) || !rawV) continue;
      if (k === 'position' && /^(?:fixed|sticky)\b/i.test(rawV)) continue;
      if (k === 'behavior' || k === '-moz-binding') continue;
      if (isRoot && (k === 'width' || k === 'height' || k === 'overflow' || k === 'margin' || k === 'padding')) continue;
      const v = sanitizeCssUrls(rawV, cssHref, zip).trim();
      if (v) decls.push(`${k}: ${v}`);
    }
    if (decls.length) out.push(`${head} { ${decls.join('; ')}; }`);
  }
  return out.join('\n');
}

const PRINT_DEFAULTS_CSS = `
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #111; font-family: Georgia, "Times New Roman", serif; font-size: 10.5pt; line-height: 1.42; }
`;

const PRINT_PROTECT_CSS = `
@page { size: 148mm 210mm; margin: 11mm 10mm; }
.ruru-epub-ch { break-before: page; page-break-before: always; }
.ruru-epub-ch:first-of-type { break-before: auto; page-break-before: auto; }
img, svg { max-width: 100%; max-height: 175mm; height: auto; break-inside: avoid; page-break-inside: avoid; }
figure { break-inside: avoid; page-break-inside: avoid; max-width: 100%; }
img.ruru-fig { display: inline !important; height: 1.05em !important; width: auto !important; max-height: none !important; vertical-align: -0.12em; break-inside: auto; }
h1, h2, h3, h4 { break-after: avoid; page-break-after: avoid; }
table { max-width: 100%; border-collapse: collapse; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; }
`;

/** Only truly tiny inline figurine images (`w ≤ 48 && h ≤ 48`), never diagrams or covers. */
function isTinyFigurine(zip: Zip, zipPath: string, sizeCache: Map<string, { w: number; h: number } | null>): boolean {
  if (!sizeCache.has(zipPath)) {
    const b = zip.read(zipPath);
    sizeCache.set(zipPath, b ? imageSize(b) : null);
  }
  const s = sizeCache.get(zipPath);
  return Boolean(s && s.w > 0 && s.h > 0 && s.w <= 48 && s.h <= 48);
}

/**
 * Builds the temp directory with extracted safe assets (images, de-obfuscated fonts)
 * and the sanitized, paginated `index.html` from all `spine` chapters.
 */
export function buildPrintableEpub(epubBytes: Buffer, workDir: string): { htmlPath: string; html: string; pkg: Package } {
  const zip = new Zip(epubBytes);
  const pkg = readPackage(zip);
  if (drmOf(zip, pkg.types)) throw new Error(DRM_MSG);
  if (!pkg.spine.length) throw new Error('Το EPUB δεν περιέχει αναγνώσιμα κεφάλαια.');

  const obf = obfuscatedFonts(zip);
  const assetsDir = path.join(workDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });

  // Extract only safe assets (images & fonts, never META-INF / scripts / traversal)
  for (const name of zip.entries.keys()) {
    if (!safeZipName(name) || name.toUpperCase().startsWith('META-INF/')) continue;
    const ext = path.posix.extname(name).toLowerCase();
    if (!SAFE_ASSET_EXT.has(ext)) continue;
    const raw = zip.read(name);
    if (!raw) continue;
    const alg = obf.get(name);
    const bytes = alg ? deobfuscateFont(raw, alg, pkg.uniqueId, pkg.identifiers) : raw;
    const dest = path.join(assetsDir, ...name.split('/'));
    if (!dest.startsWith(assetsDir + path.sep)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bytes);
  }

  const seenCss = new Set<string>();
  const cssParts: string[] = [];
  const sections: string[] = [];
  const sizeCache = new Map<string, { w: number; h: number } | null>();

  for (let idx = 0; idx < pkg.spine.length; idx++) {
    const chHref = pkg.spine[idx];
    const raw = zip.text(chHref) ?? '';
    if (!raw.trim()) continue;

    // Collect linked CSS (once per file) & inline <style>
    let inStyle = false;
    let styleBuf = '';
    for (const t of tokens(raw)) {
      if (t.t === 'open') {
        const n = local(t.name);
        if (n === 'link' && /stylesheet/i.test(t.attrs.rel ?? '') && t.attrs.href) {
          const href = resolveHref(chHref, t.attrs.href);
          if (href && !seenCss.has(href) && safeZipName(href) && zip.has(href)) {
            seenCss.add(href);
            const clean = sanitizePrintCss(zip.text(href) ?? '', href, zip);
            if (clean) cssParts.push(clean);
          }
        } else if (n === 'style' && !t.self) {
          inStyle = true;
          styleBuf = '';
        }
      } else if (t.t === 'text' && inStyle) {
        styleBuf += t.text;
      } else if (t.t === 'close' && local(t.name) === 'style' && inStyle) {
        inStyle = false;
        const clean = sanitizePrintCss(styleBuf, chHref, zip);
        if (clean) cssParts.push(clean);
      }
    }

    // Sanitize XHTML body
    const hasBody = /<(?:\w+:)?body\b/i.test(raw);
    let inBody = !hasBody;
    const skipStack: string[] = [];
    const openStack: string[] = [];
    const out: string[] = [];
    let hasContent = false;

    for (const t of tokens(raw)) {
      if (t.t === 'text') {
        if (inBody && !skipStack.length) {
          if (t.text.trim()) hasContent = true;
          out.push(escHtml(t.text));
        }
        continue;
      }
      const n = local(t.name);
      if (t.t === 'close') {
        if (skipStack.length) {
          const at = skipStack.lastIndexOf(n);
          if (at >= 0) skipStack.splice(at);
          continue;
        }
        if (n === 'body') {
          inBody = false;
          continue;
        }
        if (!inBody) continue;
        const at = openStack.lastIndexOf(n);
        if (at >= 0) while (openStack.length > at) out.push(`</${openStack.pop()}>`);
        continue;
      }
      if (n === 'body') {
        inBody = true;
        continue;
      }
      if (skipStack.length) {
        if (BLOCKED_SUBTREE.has(n) && !t.self) skipStack.push(n);
        continue;
      }
      if (BLOCKED_SUBTREE.has(n)) {
        if (!t.self) skipStack.push(n);
        continue;
      }
      if (!inBody || !ALLOWED_TAGS.has(n)) continue;

      const attrs: string[] = [];
      let classAttr = (t.attrs.class ?? '').trim();
      for (const [k, v] of Object.entries(t.attrs)) {
        if (k.startsWith('on') || k === 'class') continue;
        if (ALLOWED_ATTRS.has(k)) attrs.push(`${ATTR_CASE[k] ?? k}="${escAttr(v)}"`);
        else if (k === 'style') {
          const clean = sanitizeInlineStyle(v, chHref, zip);
          if (clean) attrs.push(`style="${escAttr(clean)}"`);
        }
      }

      if (n === 'img' || n === 'image') {
        const rawSrc = (t.attrs.src ?? t.attrs['xlink:href'] ?? t.attrs.href ?? '').trim();
        if (!rawSrc || UNSAFE_URL_RE.test(rawSrc)) continue;
        const resolved = resolveHref(chHref, rawSrc);
        if (!resolved || !safeZipName(resolved) || !zip.has(resolved) || !SAFE_ASSET_EXT.has(path.posix.extname(resolved).toLowerCase())) continue;
        const relUrl = `assets/${encodeRelPath(resolved)}`;
        attrs.push(n === 'img' ? `src="${escAttr(relUrl)}"` : `href="${escAttr(relUrl)}"`);
        if (n === 'img' && isTinyFigurine(zip, resolved, sizeCache)) {
          classAttr = classAttr ? `${classAttr} ruru-fig` : 'ruru-fig';
        }
        hasContent = true;
      }

      if (classAttr) attrs.push(`class="${escAttr(classAttr)}"`);
      const attrStr = attrs.length ? ' ' + attrs.join(' ') : '';
      if (SELF_CLOSING.has(n)) out.push(`<${n}${attrStr}/>`);
      else if (t.self) out.push(`<${n}${attrStr}></${n}>`);
      else {
        out.push(`<${n}${attrStr}>`);
        openStack.push(n);
      }
    }
    while (openStack.length) out.push(`</${openStack.pop()}>`);
    if (hasContent) sections.push(`<section class="ruru-epub-ch" id="ch-${idx}">${out.join('')}</section>`);
  }

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<title>${escHtml(pkg.title || 'Book')}</title>
<style>
${PRINT_DEFAULTS_CSS}
${cssParts.join('\n')}
${PRINT_PROTECT_CSS}
</style>
</head>
<body>
${sections.join('\n')}
</body>
</html>`;

  const htmlPath = path.join(workDir, 'index.html');
  fs.writeFileSync(htmlPath, html, 'utf8');
  return { htmlPath, html, pkg };
}

// ---------------------------------------------------------------------------
// Headless Edge / Chrome / Chromium fallback

function findPdfBrowser(): string | null {
  const envExe = process.env.KNIGHTBASE_PDF_BROWSER?.trim();
  if (envExe && fs.existsSync(envExe)) return envExe;
  return findChromium();
}

async function renderWithBrowser(htmlPath: string, pdfPath: string, workDir: string): Promise<void> {
  const exe = findPdfBrowser();
  if (!exe) {
    throw new Error('Δεν βρέθηκε μηχανή εκτύπωσης PDF (Electron, Microsoft Edge ή Google Chrome). / No PDF renderer found (Electron, Microsoft Edge or Google Chrome).');
  }
  const url = pathToFileURL(htmlPath).href;
  const run = async (headlessFlag: string) => {
    const profileDir = path.join(workDir, `prof-${headlessFlag.replace(/[^a-z]/g, '')}`);
    fs.mkdirSync(profileDir, { recursive: true });
    await execFileAsync(
      exe,
      [
        headlessFlag,
        '--disable-gpu',
        '--no-sandbox',
        '--disable-extensions',
        '--no-first-run',
        '--no-pdf-header-footer',
        '--allow-file-access-from-files',
        `--user-data-dir=${profileDir}`,
        `--print-to-pdf=${pdfPath}`,
        url,
      ],
      { windowsHide: true, timeout: RENDER_TIMEOUT_MS },
    );
  };
  try {
    await run('--headless=new');
  } catch {
    if (!fs.existsSync(pdfPath) || fs.statSync(pdfPath).size < 16) {
      await run('--headless');
    }
  }
  if (!fs.existsSync(pdfPath) || fs.statSync(pdfPath).size < 16) {
    throw new Error('Η μετατροπή του EPUB σε PDF δεν παρήγαγε αρχείο.');
  }
  const head = Buffer.alloc(5);
  const fd = fs.openSync(pdfPath, 'r');
  try {
    fs.readSync(fd, head, 0, 5, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (!head.toString('latin1').startsWith('%PDF-')) {
    throw new Error('Το αρχείο που δημιουργήθηκε δεν είναι έγκυρο PDF.');
  }
}

// ---------------------------------------------------------------------------
// Disk cache & main conversion function

const defaultCacheDir = () => path.join(appLocalDir(), 'cache', 'epub-pdf');

function pruneCache(cacheDir: string): void {
  try {
    const files = fs
      .readdirSync(cacheDir)
      .filter((f) => f.endsWith('.pdf'))
      .map((f) => {
        const full = path.join(cacheDir, f);
        const st = fs.statSync(full);
        return { full, size: st.size, mtime: st.mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
    let total = 0;
    for (let i = 0; i < files.length; i++) {
      total += files[i].size;
      if (i >= CACHE_MAX_FILES || total > CACHE_MAX_BYTES) {
        try {
          fs.rmSync(files[i].full, { force: true });
        } catch {
          /* in use */
        }
      }
    }
  } catch {
    /* ignore */
  }
}

const inFlight = new Map<string, Promise<string>>();

export interface EpubToPdfOptions {
  cacheDir?: string;
}

/**
 * Converts a DRM-free EPUB file into a paginated digital PDF with disk caching (SHA-256 + `EPUB_PDF_VERSION`).
 * Returns the cached PDF path and whether it was served from cache (`cached: true`).
 */
export async function epubToPdf(epubFile: string, opts: EpubToPdfOptions = {}): Promise<{ pdfPath: string; cached: boolean }> {
  const bytes = fs.readFileSync(epubFile);
  // Immediate ZIP / OPF / DRM check before the cache key (so corrupt or DRM-protected EPUBs fail cleanly)
  const zip = new Zip(bytes);
  const pkg = readPackage(zip);
  if (drmOf(zip, pkg.types)) throw new Error(DRM_MSG);

  const hash = crypto.createHash('sha256').update(EPUB_PDF_VERSION).update('\0').update(bytes).digest('hex');
  const cacheDir = opts.cacheDir ?? defaultCacheDir();
  fs.mkdirSync(cacheDir, { recursive: true });
  const cachePath = path.join(cacheDir, `${hash}.pdf`);

  if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 16) {
    try {
      fs.utimesSync(cachePath, new Date(), new Date());
    } catch {
      /* ignore */
    }
    return { pdfPath: cachePath, cached: true };
  }

  const key = `${cacheDir}:${hash}`;
  const pending = inFlight.get(key);
  if (pending) {
    return { pdfPath: await pending, cached: false };
  }

  const task = (async () => {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'knightbase-epub2pdf-'));
    try {
      const { htmlPath } = buildPrintableEpub(bytes, workDir);
      const outPdf = path.join(workDir, 'book.pdf');
      const usedElectron = await printHtmlToPdf(htmlPath, outPdf, RENDER_TIMEOUT_MS);
      if (!usedElectron) await renderWithBrowser(htmlPath, outPdf, workDir);
      const tmpCache = path.join(cacheDir, `${hash}.${process.pid}.${Date.now()}.tmp`);
      fs.copyFileSync(outPdf, tmpCache);
      try {
        fs.renameSync(tmpCache, cachePath);
      } catch {
        fs.rmSync(tmpCache, { force: true });
      }
      pruneCache(cacheDir);
      return cachePath;
    } finally {
      try {
        fs.rmSync(workDir, { recursive: true, force: true });
      } catch {
        /* in use */
      }
    }
  })();

  inFlight.set(key, task);
  try {
    return { pdfPath: await task, cached: false };
  } finally {
    inFlight.delete(key);
  }
}
