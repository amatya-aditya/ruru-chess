// Website: site/dist, with English at the root and Greek at /el/. Static files, with no
// dependencies and no cookies. Version and links from package.json (`homepage`, `repository`,
// `funding`, `bugs.email`), sizes and SHA-256 checksums from release/ (node scripts/make-release.mjs).
// Without a GitHub link, a preview builds with a top banner; without Ko-fi, the "Support" section is omitted.
// Usage: node scripts/build-site.mjs [--check: error if anything is missing for release] [--from-github: sizes & SHA-256 from GitHub Release]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'site', 'src');
const out = path.join(root, 'site', 'dist');
const rel = path.join(root, 'release', 'ruru');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const { render, renderPrivacy, renderTerms, renderLanding } = await import(pathToFileURL(path.join(src, 'page.mjs')).href);
const content = (await import(pathToFileURL(path.join(src, 'content.mjs')).href)).default;
const guides = (await import(pathToFileURL(path.join(src, 'pages.mjs')).href)).default;

/** languages: the first one goes at the root */
const LANGS = [
  { lang: 'en', dir: '' },
  { lang: 'el', dir: 'el/' },
];
/** the installer */
const FULL = 'Ruru-Chess-Setup.exe';

// same link parsing as src/server/about.ts
const https = (u) => (typeof u === 'string' && /^https:\/\/\S+$/.test(u) ? u : null);
const urlOf = (x) => (typeof x === 'string' ? x : x?.url);
const repoMatch = /^(?:github:|(?:git\+)?https:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(String(urlOf(pkg.repository) ?? '').trim());
const gh = repoMatch ? `https://github.com/${repoMatch[1]}/${repoMatch[2]}` : null;
const kofi = https(urlOf(Array.isArray(pkg.funding) ? pkg.funding[0] : pkg.funding));
const homepage = https(pkg.homepage);
const site = homepage ? homepage.replace(/\/?$/, '/') : null;
const email = typeof pkg.bugs === 'object' && /^\S+@\S+$/.test(pkg.bugs.email ?? '') ? pkg.bugs.email : null;
const privacy = fs.readFileSync(path.join(root, 'PRIVACY.md'), 'utf8').replace(/\r\n/g, '\n').split('<!-- el -->');
const terms = fs.readFileSync(path.join(root, 'TERMS.md'), 'utf8').replace(/\r\n/g, '\n').split('<!-- el -->');
const preview = !gh;
if (process.argv.includes('--check') && (preview || /\[(CONTROLLER|EMAIL)\]/.test([...privacy, ...terms].join(''))))
  throw new Error('Λείπει το "repository" στο package.json ή ο υπεύθυνος / το email στα PRIVACY.md και TERMS.md');
if (preview) console.warn('Προεπισκόπηση: λείπει το "repository" στο package.json.');

const base = gh ? `${gh}/releases/latest/download/` : null;
const links = {
  base,
  full: base ? base + FULL : '#download',
  portable: base ? `${base}Ruru-Chess-Portable.zip` : '#download',
  macArm: base ? `${base}Ruru-Chess-macOS-arm64.dmg` : '#download',
  macX64: base ? `${base}Ruru-Chess-macOS-x64.dmg` : '#download',
  linuxAppImage: base ? `${base}Ruru-Chess-Linux-x64.AppImage` : '#download',
  linuxDeb: base ? `${base}Ruru-Chess-Linux-x64.deb` : '#download',
  linuxArmAppImage: base ? `${base}Ruru-Chess-Linux-arm64.AppImage` : '#download',
  linuxArmDeb: base ? `${base}Ruru-Chess-Linux-arm64.deb` : '#download',
  release: gh ? `${gh}/releases/latest` : '#download',
  releases: gh ? `${gh}/releases` : '#download',
  repo: gh ?? '#',
  issues: gh ? `${gh}/issues` : '#',
  license: gh ? `${gh}/blob/main/LICENSE` : '#',
  agpl: gh ? `${gh}/blob/main/licenses/AGPL-3.0.txt` : '#',
  credits: gh ? `${gh}/blob/main/CREDITS.md` : '#',
  kofi: kofi ?? '#support',
};

const fromGitHub = process.argv.includes('--from-github');
let ghRelease = null;
let ghSumsText = null;
if (fromGitHub) {
  if (!repoMatch) throw new Error('Λείπει το "repository" στο package.json για --from-github');
  const apiUrl = `https://api.github.com/repos/${repoMatch[1]}/${repoMatch[2]}/releases/tags/v${pkg.version}`;
  const res = await fetch(apiUrl, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ruru-build-site' } });
  if (!res.ok) throw new Error(`Αποτυχία ανάγνωσης GitHub Release v${pkg.version} (${res.status})`);
  ghRelease = await res.json();
  const sumsAsset = (ghRelease.assets ?? []).find((a) => a.name === 'SHA256SUMS.txt');
  if (sumsAsset?.browser_download_url) {
    const sRes = await fetch(sumsAsset.browser_download_url, { headers: { 'User-Agent': 'ruru-build-site' } });
    if (!sRes.ok) throw new Error(`Αποτυχία λήψης SHA256SUMS.txt (${sRes.status})`);
    ghSumsText = await sRes.text();
  }
}

const ghSizeMap = new Map((ghRelease?.assets ?? []).map((a) => [a.name, a.size]));
const mb = (f) => {
  if (fromGitHub) return ghSizeMap.has(f) ? String(Math.round(ghSizeMap.get(f) / 1e6)) : '?';
  return fs.existsSync(path.join(rel, f)) ? String(Math.round(fs.statSync(path.join(rel, f)).size / 1e6)) : '?';
};
const sumsFile = path.join(rel, 'SHA256SUMS.txt');
const sumsRaw = fromGitHub ? ghSumsText : fs.existsSync(sumsFile) ? fs.readFileSync(sumsFile, 'utf8') : null;
const files = sumsRaw
  ? sumsRaw
      .split('\n')
      .map((l) => /^([0-9a-f]{64})\s+(\S+)$/.exec(l.trim()))
      .filter(Boolean)
      .map((m) => ({ hash: m[1], name: m[2], mb: mb(m[2]), href: base ? base + m[2] : '#download' }))
  : [];
const setupHash = files.find((f) => f.name === FULL)?.hash ?? null;
const setupVt = setupHash ? `https://www.virustotal.com/gui/file/${setupHash}` : null;
const builtAt = fromGitHub && ghRelease?.published_at
  ? new Date(ghRelease.published_at)
  : fs.existsSync(path.join(rel, FULL))
    ? fs.statSync(path.join(rel, FULL)).mtime
    : new Date();

// Lucide icons (ISC), same as the app: only those used by the page
const used = new Set([...fs.readFileSync(path.join(src, 'page.mjs'), 'utf8').matchAll(/icon\('([\w-]+)'\)/g)].map((m) => m[1]));
const icons = new Map();
for (const name of used) {
  const file = path.join(root, 'node_modules', 'lucide-react', 'dist', 'esm', 'icons', `${name}.mjs`);
  if (!fs.existsSync(file)) throw new Error(`Δεν υπάρχει εικονίδιο Lucide «${name}»`);
  const { __iconData } = await import(pathToFileURL(file).href);
  const inner = __iconData.node.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([k]) => k !== 'key').map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('');
  icons.set(name, `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`);
}
const icon = (name) => icons.get(name);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'assets', 'img'), { recursive: true });
for (const f of ['style.css', 'site.js']) fs.copyFileSync(path.join(src, f), path.join(out, 'assets', f));
for (const f of fs.readdirSync(path.join(src, 'img'))) fs.copyFileSync(path.join(src, 'img', f), path.join(out, 'assets', 'img', f));
fs.copyFileSync(path.join(root, 'public', 'icon.png'), path.join(out, 'assets', 'icon.png'));
const icoBuf = fs.readFileSync(path.join(root, 'Ruru.ico'));
fs.writeFileSync(path.join(out, 'favicon.ico'), icoBuf);
// Extract clean 48x48 & 256x256 PNGs from Ruru.ico (Google Search favicon & Schema logo)
const icoCount = icoBuf.readUInt16LE(4);
for (let k = 0; k < icoCount; k++) {
  const off = 6 + k * 16;
  const w = icoBuf[off] || 256;
  const h = icoBuf[off + 1] || 256;
  const size = icoBuf.readUInt32LE(off + 8);
  const dataOff = icoBuf.readUInt32LE(off + 12);
  if (w === 48 && h === 48) fs.writeFileSync(path.join(out, 'assets', 'favicon-48.png'), icoBuf.subarray(dataOff, dataOff + size));
  if (w === 256 && h === 256) fs.writeFileSync(path.join(out, 'assets', 'logo-256.png'), icoBuf.subarray(dataOff, dataOff + size));
}
fs.writeFileSync(path.join(out, '.nojekyll'), '');

const lastmod = builtAt.toISOString().slice(0, 10);
const assetVer = `${pkg.version}-${crypto
  .createHash('sha1')
  .update(fs.readFileSync(path.join(src, 'style.css')))
  .update(fs.readFileSync(path.join(src, 'site.js')))
  .digest('hex')
  .slice(0, 8)}`;

for (const [i, { lang, dir }] of LANGS.entries()) {
  const t = content[lang];
  const other = LANGS[1 - i];
  const date = new Intl.DateTimeFormat(lang === 'el' ? 'el-GR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(builtAt);
  const guidesForLang = guides.filter((g) => g[lang]);
  const c = {
    root: dir ? '../' : '',
    otherLang: other.lang,
    otherLangHref: dir ? '../' + other.dir : other.dir,
    site,
    pageUrl: site ? site + dir : null,
    lastmod,
    guides: guidesForLang,
    preview,
    links,
    files,
    fullName: FULL,
    setupVt,
    kofi,
    email,
    year: new Date().getFullYear(),
    // raw version for schema.org; assetVer (with hash) for ?v= for automatic cache busting
    rev: pkg.version,
    assetVer,
    vars: {
      version: pkg.version.replace(/-(\w+)$/, (m, s) => ` ${s.toUpperCase()}`),
      setupMB: mb(FULL),
      portableMB: mb('Ruru-Chess-Portable.zip'),
      portableUrl: links.portable,
      macArmUrl: links.macArm,
      macX64Url: links.macX64,
      linuxAppImageUrl: links.linuxAppImage,
      linuxDebUrl: links.linuxDeb,
      linuxArmAppImageUrl: links.linuxArmAppImage,
      linuxArmDebUrl: links.linuxArmDeb,
      setupVt: setupVt ?? '',
      date,
      issues: links.issues,
      repo: links.repo,
      email: email ?? '',
    },
  };
  fs.mkdirSync(path.join(out, dir), { recursive: true });
  fs.writeFileSync(path.join(out, dir, 'index.html'), render(lang, t, c, icon));
  fs.writeFileSync(path.join(out, dir, 'privacy.html'), renderPrivacy(lang, t, c, privacy[i]));
  fs.writeFileSync(path.join(out, dir, 'terms.html'), renderTerms(lang, t, c, terms[i]));
  for (const g of guidesForLang) {
    const gDir = path.join(out, dir, g.slug);
    fs.mkdirSync(gDir, { recursive: true });
    fs.writeFileSync(
      path.join(gDir, 'index.html'),
      renderLanding(lang, g, t, { ...c, root: dir ? '../../' : '../' }, icon),
    );
  }
}

fs.writeFileSync(
  path.join(out, '_headers'),
  `/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: SAMEORIGIN
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()

/assets/style.css
  Cache-Control: public, max-age=31536000, immutable

/assets/site.js
  Cache-Control: public, max-age=31536000, immutable

/assets/img/*
  Cache-Control: public, max-age=2592000

/assets/icon.png
  Cache-Control: public, max-age=2592000

/assets/favicon-48.png
  Cache-Control: public, max-age=2592000

/assets/logo-256.png
  Cache-Control: public, max-age=2592000

/favicon.ico
  Cache-Control: public, max-age=2592000

/robots.txt
  Cache-Control: public, max-age=3600

/sitemap.xml
  Cache-Control: public, max-age=3600

/llms.txt
  Cache-Control: public, max-age=3600
`,
);

fs.writeFileSync(
  path.join(out, 'site.webmanifest'),
  JSON.stringify(
    {
      name: 'Ruru Chess',
      short_name: 'Ruru',
      description: content.en.description,
      start_url: '/',
      display: 'browser',
      background_color: '#F9F7F2',
      theme_color: '#175CD3',
      icons: [
        { src: '/assets/favicon-48.png', sizes: '48x48', type: 'image/png' },
        { src: '/assets/icon.png', sizes: '128x128', type: 'image/png' },
        { src: '/assets/logo-256.png', sizes: '256x256', type: 'image/png' },
      ],
    },
    null,
    2,
  ) + '\n',
);

if (site) {
  const staticPages = [''];
  const urls = [];
  for (const p of staticPages) {
    const enUrl = `${site}${p}`;
    const elUrl = `${site}el/${p}`;
    for (const loc of [enUrl, elUrl]) {
      urls.push(
        `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <xhtml:link rel="alternate" hreflang="en" href="${enUrl}"/>\n    <xhtml:link rel="alternate" hreflang="el" href="${elUrl}"/>\n    <xhtml:link rel="alternate" hreflang="x-default" href="${enUrl}"/>\n  </url>`,
      );
    }
  }
  for (const g of guides) {
    const enUrl = `${site}${g.slug}/`;
    const elUrl = `${site}el/${g.slug}/`;
    if (g.en && g.el) {
      for (const loc of [enUrl, elUrl]) {
        urls.push(
          `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <xhtml:link rel="alternate" hreflang="en" href="${enUrl}"/>\n    <xhtml:link rel="alternate" hreflang="el" href="${elUrl}"/>\n    <xhtml:link rel="alternate" hreflang="x-default" href="${enUrl}"/>\n  </url>`,
        );
      }
    } else if (g.en) {
      urls.push(`  <url>\n    <loc>${enUrl}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>`);
    }
  }
  fs.writeFileSync(path.join(out, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${site}sitemap.xml\n`);
  fs.writeFileSync(
    path.join(out, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`,
  );
  fs.writeFileSync(
    path.join(out, 'llms.txt'),
    `# Ruru Chess

> Free, open-source chess desktop application for Windows, macOS (Apple Silicon & Intel), and Linux (x64 & arm64). Combines local chess databases (.pgn, .cbh, .cbv, .si4), Full Game Review with the local Ruru Coach, Stockfish / Leela Chess Zero / Maia analysis, PDF & EPUB chess book study and conversion, an OTB tournament finder, opponent preparation, and live shared analysis.

- Website (English): ${site}
- Website (Greek / Ελληνικά): ${site}el/
- Latest Release: v${pkg.version} (${lastmod})
- Platforms: Windows 10 & 11 (64-bit), macOS 12+ (Apple Silicon & Intel), Linux (x64 & arm64, .AppImage & .deb)
- License: Free & open source (GPL-3.0-or-later, with parts under AGPL-3.0)
- Cost: Free and open source, with no subscriptions, no ads, and no telemetry
- Live Shared Analysis Server: https://play.ruruchess.com/
- YouTube Channel (video guides): https://www.youtube.com/@RuruChess
${
  gh
    ? `- GitHub Repository: ${gh}

## Downloads (latest release)

- Windows Installer (.exe): ${links.full}
- Windows Portable ZIP: ${links.portable}
- macOS Apple Silicon (.dmg): ${links.macArm}
- macOS Intel (.dmg): ${links.macX64}
- Linux x64 (.AppImage): ${links.linuxAppImage}
- Linux x64 (.deb): ${links.linuxDeb}
- Linux arm64 (.AppImage): ${links.linuxArmAppImage}
- Linux arm64 (.deb): ${links.linuxArmDeb}
- SHA-256 checksums: ${base}SHA256SUMS.txt
- All releases & release notes: ${links.releases}
`
    : ''
}
## Key Capabilities

- **Local Chess Databases:** Opens PGN, ChessBase (.cbh, .cbv) and Scid (.si4) files read-only, even inside .7z and .zip archives, without modifying the originals. Millions of games stay on your computer in fast SQLite indexes with configurable position index depth (12 moves up to whole game with live disk-size estimate), position/material/maneuver search, duplicate cleanup, game merging, and a manual Lichess / Chess.com "My Games" sync.
- **Live Shared Analysis on play.ruruchess.com:** Guests join from any browser with no account. Live moves, variations, arrows and the host's engine lines, encrypted WebRTC voice and camera, synced YouTube plus Twitch and Kick video, and optional Friends & Study Teams (16+).
- **Book to Database, Side-by-Side Study & Global Desktop Screen Snip:** Turns digital or scanned PDF and DRM-free EPUB chess books you own into playable games with variations, comments and exercises, or keeps the book open next to the board (one click on a diagram sets up its full FEN). Global Desktop Screen Snip captures boards (FEN) or multi-page move lists (up to 8 pages with a floating always-on-top toolbar) from YouTube, Kindle, PDF, Lichess or Chess.com. Reads Greek and German piece notation, includes native macOS Vision OCR and optional local in-app Scan Packs (PP-OCR + ONNX figurine classifier) for Windows, Linux (x64 & arm64), and Apple Silicon macOS. Everything runs 100% locally.
- **Full Game Review & Ruru Coach:** Two-pass parallel Stockfish pool (up to 4x faster), deterministic Coach explanations checked on the board with no AI language model (so no invented moves), accuracy and ACPL per phase, Game Story, quality badges including the only-move badge, and "Practise my mistakes". Play with Bots: 10 human-like bots plus optional Maia networks.
- **OTB Tournaments Finder & Opponent Prep:** Live OTB tournament catalog, currently focused on Europe. A local-only profile computes your personal entry fee with early-bird deadlines and an "Offers for me" filter (free stay, hotel discounts, women's prizes), with 79 currencies and .ics calendar export. Load a Chess-Results starting list (.xlsx) locally to scout the field and open Opponent Prep in one click. Always double-check the official tournament brochure before registering or booking travel.
- **Training, Watch Live, Settings & Themes:** Glicko-2 tactics trainer with millions of offline puzzles, 50 interactive strategy lessons, 36 endgame lessons with live Stockfish drills, Watch Live tournament broadcasts, reorganized 9-category Settings with UI Zoom (90% to 150%), customizable top tabs, notation styling, pattern themes, and a wood board.

## Pages

- [Home (English)](${site}): Full overview, screenshots, downloads, and FAQ.
- [Αρχική (Ελληνικά)](${site}el/): Πλήρης παρουσίαση στα ελληνικά, λήψη και συχνές ερωτήσεις.
${guides.map((g) => `- [${g.en.navLabel}](${site}${g.slug}/): ${g.en.description}`).join('\n')}
- [Privacy Policy](${site}privacy): Zero cookies, zero tracking, offline-first design.
- [Terms of Use](${site}terms): Open-source licensing and live relay terms.
`,
  );
}
console.log(`Έτοιμο: site/dist (έκδοση ${pkg.version}${preview ? ', προεπισκόπηση' : ''})`);
