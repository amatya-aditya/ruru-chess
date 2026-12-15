/**
 * Piece symbols (♘♗♖♕♔) on OCR-scanned pages (`ppocr.ts`). The OCR model reads
 * text nearly perfectly but does not recognize figurines: it skips them or outputs a bogus character ("2" for
 * knight, "g" for rook). Here they are detected by SHAPE:
 *
 * 1. Each line is split into "glyphs" (ink blobs) and OCR characters are aligned to them.
 * 2. Any symbol-sized glyph starting a word and followed by a move ("f3", "xd5") is a candidate.
 *    A "seed" is a candidate the model was uncertain about: almost always a figurine.
 * 3. Across the book, seeds are clustered by shape; any candidate matching a cluster is treated as a figurine,
 *    regardless of what the OCR model read. A cluster consistently read as the same character is a letter and dropped.
 *
 * Which piece each cluster represents is not decided here: each cluster gets its own character (U+E000…) and the
 * parser (`core/bookparse.ts`, `learnGlyphs`) infers it from moves where only one piece is legal.
 */
import { resize, type Gray } from './vision.ts';

/** side length of each glyph template image */
export const V = 32;
/** OCR character confidence threshold above which a glyph is considered "read" */
const SURE = 0.85;
/** similarity threshold for two glyphs of the same symbol (blurred V×V image RMS, 0-1): symbols ≤ 0.13, letters ≥ 0.24 */
const TAU = 0.15;
/** Character of the first symbol cluster; U+E000-U+E09F unnamed clusters, U+E0A0-U+E0EF clusters with a visual hint */
export const FIG_BASE = 0xe000;
/** Maximum number of unnamed clusters (U+E000-U+E09F) */
export const FIG_UNHINTED_MAX = 0xa0;
/** Base code point for clusters with a visual hint (U+E0A0-U+E0EF: 5 pieces × 16 slots for N, B, R, Q, K) */
export const FIG_HINT_BASE = 0xa0;
/** Cluster slots per piece in U+E0A0-U+E0EF */
export const FIG_HINT_SLOTS = 16;
/** Base code point for standalone symbols with a visual hint (U+E0FA-U+E0FE for N, B, R, Q, K) */
export const FIG_LONE_HINT_BASE = 0xfa;
/** Class order of the local ONNX classifier */
export const FIG_CLASSES = ['N', 'B', 'R', 'Q', 'K', 'OTHER'] as const;
/** Symbol that matches no cluster (unknown piece) */
export const FIG_LONE = String.fromCharCode(FIG_BASE + 0xff);
const FIG_SRC = '[\ue000-\ue0ff]';
export const FIG_RE = new RegExp(FIG_SRC);

/** Decode visual hint from a PUA character (U+E0A0-U+E0EF or U+E0FA-U+E0FE), or null if none. */
export function figHint(ch: string): 'N' | 'B' | 'R' | 'Q' | 'K' | null {
  if (ch.length !== 1) return null;
  const off = ch.charCodeAt(0) - FIG_BASE;
  if (off >= FIG_HINT_BASE && off < FIG_HINT_BASE + 5 * FIG_HINT_SLOTS) return FIG_CLASSES[(off - FIG_HINT_BASE) >> 4] as 'N' | 'B' | 'R' | 'Q' | 'K';
  if (off >= FIG_LONE_HINT_BASE && off < FIG_LONE_HINT_BASE + 5) return FIG_CLASSES[off - FIG_LONE_HINT_BASE] as 'N' | 'B' | 'R' | 'Q' | 'K';
  return null;
}

export interface RecChar {
  ch: string;
  /** Position within the line snip (0..1 of its width) */
  x: number;
  /** Model confidence */
  p: number;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Glyph {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Ink pixels */
  n: number;
  /** Stroke thickness (pixels): most frequent horizontal ink run length */
  sw: number;
  /** Model characters mapped to this glyph (indices into chars) */
  chars: number[];
}

/** A page text line as read by the model, with its glyphs (snip coordinates). */
export interface PLine {
  /** The snip in the page image */
  box: Box;
  /** Font size in pixels (approximate) */
  em: number;
  /** Same without glyphs descending below the baseline (parentheses, brackets, g, p, y), when smaller */
  baseEm?: number;
  /** the same without the glyphs of candidate piece symbols, when it is smaller (see `analyseLine`) */
  figEm?: number;
  chars: RecChar[];
  /** x-position of each character in the snip (pixels) */
  cx: Float32Array;
  glyphs: Glyph[];
  /** Character → glyph (-1: space) */
  assign: Int32Array;
}

export interface Cand {
  page: number;
  line: number;
  /** The (first) line glyph and how many consecutive glyphs it spans (> 1: merged fragment form) */
  glyph: number;
  span: number;
  vec: Uint8Array;
  /** Clean 32×32 image (before 3×3 blur) for the local ONNX classifier; cleared before IPC */
  raw?: Uint8Array;
  /** Softmax probabilities from the ONNX classifier in order [N, B, R, Q, K, OTHER] */
  probs?: Float32Array | number[];
  /** Model characters on it (excluding dots) and their max confidence */
  ch: string;
  p: number;
  /** Starts a word and is followed by a move ("f3", "xd5", "bd7"), or is a promotion piece ("=") */
  move: boolean;
}

const DOTS = ".,'’…·";

function crop(img: Gray, x0: number, y0: number, x1: number, y1: number): Gray {
  x0 = Math.max(0, Math.floor(x0));
  y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(img.w, Math.ceil(x1));
  y1 = Math.min(img.h, Math.ceil(y1));
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  const px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) px.set(img.px.subarray((y0 + y) * img.w + x0, (y0 + y) * img.w + x0 + w), y * w);
  return { w, h, px };
}

/** Ink threshold of a snip (between dark 2% and light 90%), or -1 if nearly uniform. */
function inkThreshold(c: Gray): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < c.px.length; i++) hist[c.px[i]]++;
  const q = (f: number) => {
    let s = 0;
    for (let v = 0; v < 256; v++) {
      s += hist[v];
      if (s >= f * c.px.length) return v;
    }
    return 255;
  };
  const lo = q(0.02);
  const hi = q(0.9);
  return hi - lo < 50 ? -1 : (lo + hi) / 2;
}

/** Connected ink components of a line (8-connected). */
function components(c: Gray, thr: number): Glyph[] {
  const { w, h, px } = c;
  const lab = new Uint8Array(w * h);
  const comps: Glyph[] = [];
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (lab[i] || px[i] >= thr) continue;
    const cm: Glyph = { x0: w, y0: h, x1: 0, y1: 0, n: 0, sw: 0, chars: [] };
    lab[i] = 1;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop()!;
      const x = j % w;
      const y = (j - x) / w;
      cm.n++;
      if (x < cm.x0) cm.x0 = x;
      if (x > cm.x1) cm.x1 = x;
      if (y < cm.y0) cm.y0 = y;
      if (y > cm.y1) cm.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const m = ny * w + nx;
          if (!lab[m] && px[m] < thr) {
            lab[m] = 1;
            stack.push(m);
          }
        }
      }
    }
    if (cm.n >= 3) comps.push(cm);
  }
  return comps;
}

/**
 * Stroke thickness of a glyph: at each ink pixel, the smaller of the horizontal and vertical ink run lengths passing
 * through it (horizontal alone would measure the crossbar of "e" or "t"), taking the median over all ink pixels.
 */
function strokeOf(c: Gray, g: Glyph, thr: number): number {
  const w = g.x1 - g.x0 + 1;
  const h = g.y1 - g.y0 + 1;
  if (w * h > 40000) return 0;
  const ink = (x: number, y: number) => c.px[(g.y0 + y) * c.w + g.x0 + x] < thr;
  const hor = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; ) {
      if (!ink(x, y)) {
        x++;
        continue;
      }
      let e = x;
      while (e < w && ink(e, y)) e++;
      for (let k = x; k < e; k++) hor[y * w + k] = e - x;
      x = e;
    }
  }
  const hist = new Uint32Array(64);
  let total = 0;
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; ) {
      if (!ink(x, y)) {
        y++;
        continue;
      }
      let e = y;
      while (e < h && ink(x, e)) e++;
      for (let k = y; k < e; k++) {
        hist[Math.min(63, Math.min(e - y, hor[k * w + x]))]++;
        total++;
      }
      y = e;
    }
  }
  if (!total) return 0;
  // Median interpolated within its bin (thicknesses are a few pixels: 4 or 5 regular, 7 bold)
  let acc = 0;
  for (let v = 1; v < 64; v++) {
    if (acc + hist[v] >= total / 2) return v - 0.5 + (total / 2 - acc) / hist[v];
    acc += hist[v];
  }
  return 63;
}

/**
 * The tallest glyph that is not alone at its height (two lines that stuck together, a bracket, a smudge would give
 * fake large letters): it needs at least two others at 80% of it.
 */
function tallest(list: Glyph[]): number {
  const hs = list.map((g) => g.y1 - g.y0 + 1).sort((a, b) => b - a);
  let top = hs[0] ?? 0;
  // (not below half of the tallest: in "1...e5" the three dots are the only ones of equal height, and the line came out
  // with a font size as small as a dot)
  for (let i = 0; i + 2 < hs.length && hs[i] >= 0.5 * hs[0]; i++) {
    if (hs[i + 2] >= 0.8 * hs[i]) {
      top = hs[i];
      break;
    }
  }
  return top;
}

/**
 * Glyphs of a line: connected ink components, with small pieces merged into whatever lies above or below them (dot of i,
 * king's cross, ":", "="). Also returns the font size: snip height overestimates it (up to ×1.4), whereas the tallest
 * glyph is at most ~0.9 em. `baseEm`: same computed only from baseline glyphs without descenders such as parentheses,
 * brackets, g, p, y (≤ `em`).
 */
export function glyphsOf(c: Gray, em0: number): { glyphs: Glyph[]; em: number; baseEm: number } {
  const thr = inkThreshold(c);
  if (thr < 0) return { glyphs: [], em: em0, baseEm: em0 };
  // Fragments from neighboring lines at the snip edge: discard
  const comps = components(c, thr).filter((cm) => !((cm.y0 === 0 || cm.y1 === c.h - 1) && cm.y1 - cm.y0 + 1 < 0.3 * em0));
  const em = Math.min(em0, 1.25 * tallest(comps));
  // (descenders below the baseline are often taller than capitals; two parentheses and three king symbols,
  // "1.♔f2?? h4! 2.♔f3 (2.♔g2 g4) 2...h3", gave 1.3 times the page font size)
  const bottoms = comps.map((g) => g.y1).sort((a, b) => a - b);
  const base = bottoms[bottoms.length >> 1] ?? 0;
  const baseTop = tallest(comps.filter((g) => g.y1 - base <= 0.1 * em0));
  const baseEm = baseTop > 0 ? Math.min(em, 1.25 * baseTop) : em;
  comps.sort((a, b) => a.x0 - b.x0);
  const join = (g: Glyph, s: Glyph) => {
    g.x0 = Math.min(g.x0, s.x0);
    g.x1 = Math.max(g.x1, s.x1);
    g.y0 = Math.min(g.y0, s.y0);
    g.y1 = Math.max(g.y1, s.y1);
    g.n += s.n;
  };
  const tall = (g: Glyph) => g.y1 - g.y0 + 1 >= 0.45 * em;
  const overlap = (a: Glyph, b: Glyph) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1;
  const glyphs: Glyph[] = comps.filter(tall).map((g) => ({ ...g }));
  const smalls: Glyph[] = [];
  for (const s of comps) {
    if (tall(s)) continue;
    const host = glyphs.find((g) => overlap(g, s) >= 0.6 * (s.x1 - s.x0 + 1)) ?? smalls.find((g) => overlap(g, s) >= 0.6 * Math.min(s.x1 - s.x0 + 1, g.x1 - g.x0 + 1));
    if (host) join(host, s);
    else smalls.push({ ...s });
  }
  const out = [...glyphs, ...smalls].sort((a, b) => a.x0 + a.x1 - (b.x0 + b.x1));
  for (const g of out) g.sw = strokeOf(c, g, thr);
  return { glyphs: out, em, baseEm };
}

/**
 * Map each non-space model character to its glyph via minimum-cost monotonic alignment. Cost is distance plus penalties
 * for a dot on a large glyph or a letter on a dot, more characters than fit the glyph, or a glyph left without a character.
 */
export function assignChars(chars: RecChar[], cx: Float32Array, glyphs: Glyph[], em: number): Int32Array {
  const assign = new Int32Array(chars.length).fill(-1);
  const idx: number[] = [];
  chars.forEach((c, i) => {
    if (c.ch !== ' ') idx.push(i);
  });
  const n = idx.length;
  const m = glyphs.length;
  if (!n || !m) return assign;
  const tiny = glyphs.map((g) => g.y1 - g.y0 + 1 < 0.25 * em && g.x1 - g.x0 + 1 < 0.25 * em);
  const cost = (i: number, j: number) => {
    const x = cx[idx[i]];
    const g = glyphs[j];
    const out = x < g.x0 ? g.x0 - x : x > g.x1 ? x - g.x1 : 0;
    const ch = chars[idx[i]].ch;
    const dot = DOTS.includes(ch);
    // Period, comma, and apostrophe are never a large glyph (the model often places them on a symbol it couldn't
    // read); nor is a letter or digit a tiny dot ("...a6": "a" used to align to the ellipsis)
    const odd = (dot && g.y1 - g.y0 + 1 >= 0.45 * em && g.x1 - g.x0 + 1 >= 0.36 * em) || (!dot && tiny[j] && /[A-Za-z0-9]/.test(ch)) ? 0.6 : 0;
    return (out * 2 + 0.2 * Math.abs(x - (g.x0 + g.x1) / 2)) / em + odd;
  };
  // How many characters fit in one glyph (touching letters allow more); each extra costs, so a letter
  // isn't squeezed into the adjacent glyph ("...a6": "a" went into "6" leaving its own glyph "unread")
  const room = glyphs.map((g) => Math.max(1, Math.round((g.x1 - g.x0 + 1) / (0.45 * em))));
  // Leaving a glyph without a character has a small cost (piece symbols rightly stay unmatched, dots often do)
  const skip = new Float32Array(m + 1);
  for (let k = 0; k < m; k++) skip[k + 1] = skip[k] + (tiny[k] ? 0.05 : 0.15);
  const dp = new Float32Array(n * m);
  const from = new Int32Array(n * m);
  const cnt = new Int32Array(n * m);
  for (let i = 0; i < n; i++) {
    // Best so far from an earlier glyph (j' < j), including the cost of glyphs skipped up to j
    let best = Infinity;
    let bj = 0;
    for (let j = 0; j < m; j++) {
      if (i === 0) {
        dp[j] = cost(0, j) + skip[j];
        from[j] = -1;
        cnt[j] = 1;
        continue;
      }
      const stay = dp[(i - 1) * m + j] + (cnt[(i - 1) * m + j] >= room[j] ? 0.4 : 0);
      const jump = best + skip[j];
      if (stay <= jump) {
        dp[i * m + j] = stay + cost(i, j);
        from[i * m + j] = j;
        cnt[i * m + j] = cnt[(i - 1) * m + j] + 1;
      } else {
        dp[i * m + j] = jump + cost(i, j);
        from[i * m + j] = bj;
        cnt[i * m + j] = 1;
      }
      const prev = dp[(i - 1) * m + j] - skip[j + 1];
      if (prev < best) {
        best = prev;
        bj = j;
      }
    }
  }
  let j = 0;
  const end = (k: number) => dp[(n - 1) * m + k] + skip[m] - skip[k + 1];
  for (let k = 1; k < m; k++) if (end(k) < end(j)) j = k;
  for (let i = n - 1; i >= 0; i--) {
    assign[idx[i]] = j;
    glyphs[j].chars.unshift(idx[i]);
    j = i > 0 ? from[i * m + j] : j;
  }
  return assign;
}

/** Clean glyph image in a V×V square (aspect-preserved, white padding), before 3×3 blur. */
export function glyphRaw(c: Gray, g: Box): Uint8Array {
  const t = crop(c, g.x0, g.y0, g.x1 + 1, g.y1 + 1);
  const side = Math.max(t.w, t.h);
  const sq = new Uint8Array(side * side).fill(255);
  const ox = (side - t.w) >> 1;
  const oy = (side - t.h) >> 1;
  for (let y = 0; y < t.h; y++) sq.set(t.px.subarray(y * t.w, (y + 1) * t.w), (oy + y) * side + ox);
  return resize({ w: side, h: side, px: sq }, V, V).px;
}

/** 3×3 box blur on a V×V image (noise tolerance for Euclidean clustering). */
export function blurVec(v: Uint8Array): Uint8Array {
  const out = new Uint8Array(V * V);
  for (let y = 0; y < V; y++)
    for (let x = 0; x < V; x++) {
      let s = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= V) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= V) continue;
          s += v[yy * V + xx];
          n++;
        }
      }
      out[y * V + x] = s / n;
    }
  return out;
}

/** Glyph image in a V×V square (aspect-preserved, white padding), slightly blurred (noise tolerance). */
export function glyphVec(c: Gray, g: Box): Uint8Array {
  return blurVec(glyphRaw(c, g));
}

const MOVE_AFTER = /^(?:[a-h]?[1-8]?x?[a-h][1-8]|x[a-h][1-8])/;
/** Lenient (for candidates): also allow "1" misread as "l" or "I" ("Kcl") */
const MOVE_LOOSE = /^(?:[a-h]?[1-8]?x?[a-h][1-8lI](?![a-z])|x[a-h][1-8lI](?![a-z]))/;
/**
 * Remainder on a line from a move wrapped at line end ("", "g", "x", "xh"): the rest is on the next line (never
 * a digit: a glyph followed by "3" at the end is a full square file/rank, e.g. "20.♗f3")
 */
const LINE_END_MOVE = /^[a-h]?[x×]?[a-h]?\s*$/;
/** Before the symbol: move number ("28.", "24…", "28" when the dot merged into the symbol, not "h4.") or move ("h4", "xd7+") */
const MOVE_BEFORE = /(?:(?:^|[^a-h\d])\d{1,3}[.…]?|\.\.\.|[a-h][1-8][+#†‡!?]{0,2})$/;

/** Model text after glyph `k1` (leading spaces trimmed) and before `k0`; `end`: `after` reaches the end of the line */
function around(l: PLine, k0: number, k1: number): { after: string; before: string; end: boolean } {
  let i0 = l.chars.length;
  for (let i = 0; i < l.chars.length; i++) {
    if (l.assign[i] > k1) {
      i0 = i;
      break;
    }
  }
  let j = i0 - 1;
  while (j >= 0 && ((l.assign[j] >= k0 && l.assign[j] <= k1) || l.chars[j].ch === ' ')) j--;
  let before = '';
  for (let i = Math.max(0, j - 2); i <= j; i++) before += l.chars[i].ch;
  let after = '';
  for (let i = i0; i < Math.min(l.chars.length, i0 + 8); i++) after += l.chars[i].ch;
  return { after, before, end: i0 + 8 >= l.chars.length };
}

/**
 * One line: glyphs, alignment, and candidates (piece-symbol-sized glyphs starting a word and followed by a move,
 * regardless of what the model read on them). Also includes the MERGED form of consecutive nearly touching glyphs
 * (`span` > 1): a thin-stroked symbol split into fragments; book-wide shape clustering decides whether it is one symbol
 * or two letters. `c`: the line snip; `em0`: rough font-size estimate (snip height).
 */
export function analyseLine(c: Gray, chars: RecChar[], box: Box, em0: number, page: number, line: number): { l: PLine; cands: Cand[] } {
  const { glyphs, em, baseEm } = glyphsOf(c, em0);
  // The model places each character ~0.35 step (step = 8 px at height 48) to the right of the glyph center
  // (measured across 25,000 characters in four books, constant across the entire line)
  const lag = (0.35 * 8 * c.h) / 48;
  const cx = Float32Array.from(chars, (ch) => ch.x * c.w - lag);
  const assign = assignChars(chars, cx, glyphs, em);
  const l: PLine = { box, em, chars, cx, glyphs, assign, ...(baseEm < em ? { baseEm } : {}) };
  const cands: Cand[] = [];
  const tryCand = (k0: number, k1: number) => {
    const g = { x0: glyphs[k0].x0, y0: glyphs[k0].y0, x1: glyphs[k0].x1, y1: glyphs[k0].y1 };
    const own: RecChar[] = [];
    for (let k = k0; k <= k1; k++) {
      g.x0 = Math.min(g.x0, glyphs[k].x0);
      g.x1 = Math.max(g.x1, glyphs[k].x1);
      g.y0 = Math.min(g.y0, glyphs[k].y0);
      g.y1 = Math.max(g.y1, glyphs[k].y1);
      // (a move-number dot landing on the symbol does not count as "read")
      for (const i of glyphs[k].chars) if (!DOTS.includes(chars[i].ch)) own.push(chars[i]);
    }
    const bw = g.x1 - g.x0 + 1;
    const bh = g.y1 - g.y0 + 1;
    // Exclude tall narrow glyphs ("†", "!", "?", parentheses) and lowercase-height "a", "c", "e": figurines are 0.69 em
    // and taller, and em here can be up to ×1.25 of true size (slender bishops ♗ reach ~0.53 of their height)
    if (bw < 0.36 * em || bh < 0.52 * em || bw > (k1 > k0 ? 1.2 : 1.5) * em || bw < 0.52 * bh) return;
    const { after, before, end } = around(l, k0, k1);
    // A piece symbol never precedes a period or ellipsis (prevents move-number digit splits like "14.Rc1" -> "1 <fig>.Rc1")
    if (/^[.\u2026]/.test(after.trimStart())) return;
    // Non-Latin script character on the glyph ("皇" for bishop, "主", "出"): the model doesn't know the symbol and
    // outputs whatever looks similar, often with high confidence; does not count as "read"
    const p = own.some((o) => /[⺀-鿿豈-﫿＀-￯]/.test(o.ch)) ? 0 : own.reduce((m, o) => Math.max(m, o.p), 0);
    // A piece symbol starts a word: preceded by whitespace (in ink), period, parenthesis, or "=" (not attached to
    // the previous move like "†")
    const prev = k0 > 0 ? glyphs[k0 - 1] : null;
    // (or after a move number: the dots of "1...♗e4!" in bold are larger than a quarter of an em)
    const starts = !prev || g.x0 - prev.x1 >= 0.16 * em || (prev.y1 - prev.y0 + 1 < 0.25 * em && prev.x1 - prev.x0 + 1 < 0.25 * em) || /[(\[=…/]$|\.\.\.$|(?:^|\s)\d{1,3}\.$/.test(before);
    const strict = starts && (MOVE_AFTER.test(after) || (/=$/.test(before) && p < SURE));
    // (lenient: also allow one spurious character in between that alignment assigned to the next glyph)
    const loose = starts && (MOVE_LOOSE.test(after) || MOVE_LOOSE.test(after.slice(1).trimStart()));
    // Line-wrapped move ("28.♖" then "e4" on the next line, "12.♔g" then "2"), after a move number or
    // move: single-glyph candidate with no following move, accepted as a symbol only if it matches a book symbol cluster
    const broken = k1 === k0 && starts && end && LINE_END_MOVE.test(after) && MOVE_BEFORE.test(before);
    if (!strict && !loose && !broken) return;
    const raw = glyphRaw(c, g);
    cands.push({ page, line, glyph: k0, span: k1 - k0 + 1, vec: blurVec(raw), raw, ch: own.map((o) => o.ch).join(''), p, move: strict });
  };
  for (let k = 0; k < glyphs.length; k++) {
    tryCand(k, k);
    // Glyph chain starting here: each overlaps the next in x or nearly touches it (a symbol split
    // into vertical slices); never starting from a dot ("12.♘")
    if (glyphs[k].y1 - glyphs[k].y0 + 1 < 0.25 * em && glyphs[k].x1 - glyphs[k].x0 + 1 < 0.25 * em) continue;
    let e = k;
    let right = glyphs[k].x1;
    while (e + 1 < glyphs.length && glyphs[e + 1].x0 - right <= 0.06 * em && Math.max(right, glyphs[e + 1].x1) - glyphs[k].x0 + 1 <= 1.2 * em) {
      e++;
      right = Math.max(right, glyphs[e].x1);
      tryCand(k, e);
    }
  }
  // (and the size without the candidates, `figEm`: piece symbols are taller than letters, ♗ and ♕
  // up to 50 pixels against 41 for d. A line of moves with ♗ or ♕ came out 1.28-1.31 times the page's size, while with
  // ♘ 1.24, and became a heading)
  if (cands.length) {
    const skip = new Set<number>();
    for (const cd of cands) for (let k = cd.glyph; k < cd.glyph + cd.span; k++) skip.add(k);
    const top = tallest(glyphs.filter((_, k) => !skip.has(k)));
    if (top > 0 && 1.25 * top < em) l.figEm = 1.25 * top;
  }
  return { l, cands };
}

// ---------------------------------------------------------------------------- «3 … f5»
const DOT_LINE = /^[.…·•●。]{1,4}$/;
const NUM_LINE = /^\d{1,3}$/;
/** Line starting with a move (up to two spurious characters on the piece symbol) or castling */
const MOVE_START = /^(?:\S{0,2}?[a-h]?[1-8]?x?[a-h][1-8lI]|[O0o]-[O0o])/;

const rawText = (l: PLine): string => l.chars.map((c) => c.ch).join('').trim();

/** Detection line consisting only of two to four dots, regardless of what the model read ("..", "●"): "…". */
export function isDotLine(l: PLine): boolean {
  const n = l.glyphs.length;
  const text = rawText(l).replace(/\s+/g, '');
  if (n < 2 || n > 4 || text.length > 4) return false;
  if (DOT_LINE.test(text)) return true;
  // by shape ("0香香", "*"): identical small square dots on the same baseline, spaced about their own width apart
  const gs = [...l.glyphs].sort((a, b) => a.x0 - b.x0);
  const w = gs.map((g) => g.x1 - g.x0 + 1);
  const h = gs.map((g) => g.y1 - g.y0 + 1);
  const side = [...w, ...h].sort((a, b) => a - b)[n];
  for (let k = 0; k < n; k++) {
    // (solid, not letters with a gap in the middle)
    if (gs[k].n < 0.65 * w[k] * h[k]) return false;
    if (w[k] < 0.6 * side || w[k] > 1.67 * side || h[k] < 0.6 * side || h[k] > 1.67 * side) return false;
    if (Math.abs(gs[k].y1 - gs[0].y1) > 0.5 * side) return false;
    if (k > 0 && (gs[k].x0 - gs[k - 1].x1 < 0.8 * side || gs[k].x0 - gs[k - 1].x1 > 6 * side)) return false;
  }
  return true;
}

/**
 * Black's move ellipsis in one-move-per-line books ("3 … f5"): three small isolated dots, far from
 * both the number and the move, which line detection often misses; without them the move is read as
 * White's. Detected here from the image: a number-only line, a line starting with a move to its right
 * at the same height, and only two to four dots on the baseline in the gap between them. Returns the
 * missing "…" lines (using the number's font size).
 */
export function moveDots(img: Gray, lines: PLine[], page: number): PLine[] {
  const out: PLine[] = [];
  const ink = (l: PLine) => {
    let x0 = Infinity;
    let x1 = -Infinity;
    const ys: number[] = [];
    for (const g of l.glyphs) {
      x0 = Math.min(x0, g.x0);
      x1 = Math.max(x1, g.x1);
      if (g.y1 - g.y0 + 1 >= 0.3 * l.em) ys.push(g.y1);
    }
    ys.sort((a, b) => a - b);
    return { x0: l.box.x0 + x0, x1: l.box.x0 + x1, base: l.box.y0 + (ys.length ? ys[ys.length >> 1] : l.box.y1 - l.box.y0) };
  };
  const inks = lines.map((l) => (l.glyphs.length ? ink(l) : null));
  lines.forEach((a, ai) => {
    const ia = inks[ai];
    if (!ia || !NUM_LINE.test(rawText(a))) return;
    const em = a.em;
    // nearest line to the right at the same height
    let bi = -1;
    lines.forEach((b, k) => {
      const ib = inks[k];
      if (k === ai || !ib || ib.x0 <= ia.x1 || Math.abs(ib.base - ia.base) > 0.3 * em) return;
      if (bi < 0 || ib.x0 < inks[bi]!.x0) bi = k;
    });
    if (bi < 0) return;
    const ib = inks[bi]!;
    const gap = ib.x0 - ia.x1;
    // (White's move is close to the number; dots already found by detection form a line in between)
    if (gap < 1.2 * em || gap > 14 * em || !MOVE_START.test(rawText(lines[bi]))) return;
    const thr = inkThreshold(crop(img, a.box.x0, a.box.y0, a.box.x1, a.box.y1));
    if (thr < 0) return;
    const rx = Math.round(ia.x1 + 0.2 * em);
    const ry = Math.round(ia.base - 0.6 * em);
    const region = crop(img, rx, ry, ib.x0 - 0.2 * em, ia.base + 0.25 * em);
    const comps = components(region, thr);
    if (comps.length < 2 || comps.length > 4) return;
    const small = (g: Glyph) => g.x1 - g.x0 + 1 <= 0.3 * em && g.y1 - g.y0 + 1 <= 0.3 * em && g.x1 - g.x0 + 1 >= 0.04 * em;
    const bottoms = comps.map((g) => ry + g.y1);
    if (!comps.every(small) || Math.max(...bottoms) - Math.min(...bottoms) > 0.12 * em || Math.abs(bottoms[0] - ia.base) > 0.2 * em) return;
    // close to one another (not scattered specks across the gap)
    comps.sort((p, q) => p.x0 - q.x0);
    if (comps[comps.length - 1].x1 - comps[0].x0 > 1.6 * em) return;
    const box: Box = {
      x0: Math.max(0, rx + comps[0].x0 - 2),
      y0: Math.max(0, ry + Math.min(...comps.map((g) => g.y0)) - 2),
      x1: Math.min(img.w, rx + comps[comps.length - 1].x1 + 3),
      y1: Math.min(img.h, ry + Math.max(...comps.map((g) => g.y1)) + 3),
    };
    const { l } = analyseLine(crop(img, box.x0, box.y0, box.x1, box.y1), [{ ch: '…', x: 0.5, p: 1 }], box, em, page, lines.length + out.length);
    if (!l.glyphs.length) return;
    l.em = em;
    out.push(l);
  });
  return out;
}

// ---------------------------------------------------------------------------- book-wide decision
/** per candidate: the figurine group (0…), LONE (ungrouped figurine), or -1 (letter) */
export const LONE = 0xff;

function distMean(a: Uint8Array, m: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - m[i];
    s += d * d;
  }
  return Math.sqrt(s / a.length) / 255;
}

function bestPieceProb(probs: Float32Array | number[]): { idx: number; p: number; other: number } {
  let idx = 0;
  let p = probs[0] ?? 0;
  for (let k = 1; k < 5; k++) {
    const v = probs[k] ?? 0;
    if (v > p) (p = v), (idx = k);
  }
  return { idx, p, other: probs[5] ?? 0 };
}

/**
 * Determines which candidates are piece figurines and which shape group each belongs to. Seeds (unreadable,
 * before a move) form groups; any other candidate matching a group is also a figurine, regardless of what
 * the model read on it. A group that the model almost always reads as the same high-confidence character is
 * a letter ("N" in a letter-notation book, "x", bold "d" that once came out uncertain) and is dropped. When
 * candidates have `probs` from the local ONNX classifier, false positives (`OTHER`) are rejected, Snip seeds
 * are rescued, groups get a visual hint in U+E0A0-U+E0EF, and lone figurines get one in U+E0FA-U+E0FE. When
 * both a merged shape and one of its parts are classified as figurines, the merged one is kept.
 */
export function decideFigurines(cands: Cand[], tau = TAU): { cluster: Int32Array; clusters: number } {
  const cluster = new Int32Array(cands.length).fill(-1);
  type Cl = { sum: Float32Array; n: number; mean: Float32Array };
  const cls: Cl[] = [];
  const add = (cl: Cl, v: Uint8Array) => {
    cl.n++;
    for (let k = 0; k < v.length; k++) {
      cl.sum[k] += v[k];
      cl.mean[k] = cl.sum[k] / cl.n;
    }
  };
  const nearest = (v: Uint8Array): { k: number; d: number } => {
    let k = -1;
    let d = Infinity;
    for (let i = 0; i < cls.length; i++) {
      const x = distMean(v, cls[i].mean);
      if (x < d) (d = x), (k = i);
    }
    return { k, d };
  };
  const seed = (c: Cand) => {
    if (!c.move) return false;
    if (c.probs) {
      if ((c.probs[5] ?? 0) >= 0.85) return false;
      if (c.p < SURE) return true;
      // Snip seed rescue: the classifier confidently recognizes a figurine even if OCR produced a wrong character ("2", "g", "8", "E")
      if (!/^[KQRBN]$/.test(c.ch)) {
        const bp = bestPieceProb(c.probs);
        if (bp.p >= 0.9 && bp.other < 0.05) return true;
      }
      return false;
    }
    return c.p < SURE;
  };
  for (const c of cands) {
    if (!seed(c)) continue;
    const { k, d } = nearest(c.vec);
    if (k >= 0 && d < tau) add(cls[k], c.vec);
    else {
      const cl = { sum: new Float32Array(c.vec.length), n: 0, mean: new Float32Array(c.vec.length) };
      add(cl, c.vec);
      cls.push(cl);
    }
  }
  // assign each candidate to the closest matching group (lone "groups" do not attract others)
  cands.forEach((c, i) => {
    if (c.probs && (c.probs[5] ?? 0) >= 0.9) return;
    const { k, d } = nearest(c.vec);
    if (k >= 0 && d < tau && (cls[k].n >= 2 || seed(c))) cluster[i] = k;
  });
  const stats = cls.map(() => ({ n: 0, read: 0, chars: new Map<string, number>(), probSum: new Float64Array(6), probN: 0 }));
  cands.forEach((c, i) => {
    const k = cluster[i];
    if (k < 0) return;
    const s = stats[k];
    s.n++;
    if (c.p >= SURE) {
      s.read++;
      s.chars.set(c.ch, (s.chars.get(c.ch) ?? 0) + 1);
    }
    if (c.probs && c.probs.length >= 6) {
      for (let j = 0; j < 6; j++) s.probSum[j] += c.probs[j];
      s.probN++;
    }
  });
  const keep: number[] = [];
  let clusters = 0;
  let unhintedNext = 0;
  const hintedNext = [0, 0, 0, 0, 0];
  stats.forEach((s, k) => {
    let topCh = '';
    let top = 0;
    for (const [ch, n] of s.chars) if (n > top) (topCh = ch), (top = n);
    const hasVisual = s.probN > 0;
    let bestP = 0;
    let meanBest = 0;
    const meanOther = hasVisual ? s.probSum[5] / s.probN : 0;
    if (hasVisual) {
      for (let p = 0; p < 5; p++) {
        const v = s.probSum[p] / s.probN;
        if (v > meanBest) (meanBest = v), (bestP = p);
      }
    }
    // letter: almost always read as the same valid move character or lowercase letter (no uppercase outside [KQRBN], e.g. "E" on a rook).
    // [KQRBN] are always rejected (algebraic letter-notation books); for others ("2", "g", "8"), a very confident figurine rescues the group.
    const nonChessUpper = /^[A-Z]$/.test(topCh) && !/^[KQRBN]$/.test(topCh);
    const ocrLetter = s.read > 0.6 * s.n && top > 0.5 * s.n && !nonChessUpper;
    const strongVisualFig = hasVisual && meanBest >= 0.85 && meanOther < 0.08 && !/^[KQRBN]$/.test(topCh);
    if ((ocrLetter && !strongVisualFig) || (hasVisual && meanOther >= 0.65)) keep[k] = -1;
    // lone seed: ungrouped figurine (receives any visual hint below)
    else if (s.n < 2) keep[k] = LONE;
    else if (hasVisual && meanBest >= 0.6 && meanOther < 0.35 && hintedNext[bestP] < FIG_HINT_SLOTS) {
      keep[k] = FIG_HINT_BASE + bestP * FIG_HINT_SLOTS + hintedNext[bestP]++;
      clusters++;
    } else if (unhintedNext < FIG_UNHINTED_MAX) {
      keep[k] = unhintedNext++;
      clusters++;
    } else keep[k] = LONE;
  });
  for (let i = 0; i < cluster.length; i++) {
    if (cluster[i] < 0) continue;
    let mapped = keep[cluster[i]];
    if (mapped === LONE && cands[i].probs && cands[i].probs!.length >= 6) {
      const bp = bestPieceProb(cands[i].probs!);
      if (bp.other >= 0.8) mapped = -1;
      else if (bp.p >= 0.65 && bp.other < 0.35) mapped = FIG_LONE_HINT_BASE + bp.idx;
    }
    cluster[i] = mapped;
  }
  // merged shape and its parts: the merged shape is the figurine if it belongs to a group; otherwise the parts (if none are figurines, even a lone merged shape is kept)
  const inGroup = (k: number) => k >= 0 && k < FIG_LONE_HINT_BASE;
  const byLine = new Map<string, number[]>();
  cands.forEach((c, i) => {
    const key = `${c.page}:${c.line}`;
    const a = byLine.get(key);
    if (a) a.push(i);
    else byLine.set(key, [i]);
  });
  cands.forEach((c, i) => {
    if (c.span < 2) return;
    const parts = byLine.get(`${c.page}:${c.line}`)!.filter((j) => j !== i && cands[j].glyph >= c.glyph && cands[j].glyph + cands[j].span <= c.glyph + c.span);
    if (inGroup(cluster[i])) for (const j of parts) cluster[j] = -1;
    else if (parts.some((j) => cluster[j] >= 0)) cluster[i] = -1;
  });
  return { cluster, clusters };
}

/** The character written for a figurine in group (or lone figurine) `k`. */
export const figChar = (k: number): string => (k === LONE ? FIG_LONE : String.fromCharCode(FIG_BASE + k));

// ---------------------------------------------------------------------------- text and words
/** A character of the final text and the glyph it came from (-1: space). */
interface Cell {
  s: string;
  g: number;
}

/**
 * Word space omitted by the reader: the ink gap reaches at least this fraction of the line's word gap
 * (`wordGap`). Inside a word or move ("16.♘", "10...O-O") it is much smaller, regardless of how
 * inaccurately the line em was measured.
 */
const LOST_LETTER_GAP = 0.75;
/** and at least this much, in line em units */
const LOST_LETTER_MIN_GAP = 0.2;
/** letter height, in line em units (comma, apostrophe, and period stay below) */
const LOST_LETTER_H = 0.4;

/** The line's word gap in pixels: median ink gap where the reader wrote a space (`Infinity` if none). */
function wordGap(l: PLine, host: Map<number, number>, spans: Map<number, number>): number {
  const gaps: number[] = [];
  let before = -1;
  l.chars.forEach((ch, i) => {
    const g = host.get(l.assign[i]) ?? l.assign[i];
    if (ch.ch !== ' ') {
      if (g >= 0) before = g;
      return;
    }
    const k = before + (spans.get(before) ?? 1);
    // (only visible ink gaps: on a noisy line glyphs overlap)
    if (before >= 0 && k < l.glyphs.length && l.glyphs[k].x0 > l.glyphs[k - 1].x1) gaps.push(l.glyphs[k].x0 - l.glyphs[k - 1].x1);
    before = -1;
  });
  gaps.sort((a, b) => a - b);
  return gaps.length ? gaps[gaps.length >> 1] : Infinity;
}

/**
 * Line text as characters paired with their glyph. `figs`: glyph -> piece figurine written in its place
 * (model characters over such a glyph are dropped, except for the move-number period, which alignment
 * often assigns to the figurine); `spans`: figurines from merged glyphs (first glyph -> count).
 */
function lineCells(l: PLine, figs: Map<number, string>, spans: Map<number, number>): Cell[] {
  // (merged figurine: its remaining glyphs are treated as nonexistent)
  const host = new Map<number, number>();
  for (const [k, n] of spans) for (let j = 1; j < n; j++) host.set(k + j, k);
  const cells: Cell[] = [];
  const last = () => cells[cells.length - 1]?.s ?? '';
  const order = [...figs.keys()].sort((a, b) => a - b);
  let next = 0;
  let prevG = -1;
  // glyph of the last cell with ink (character or figurine)
  let lastG = -1;
  const flush = (upto: number) => {
    while (next < order.length && order[next] < upto) {
      if (cells.length && !/[\s.(\[…=]/.test(last())) cells.push({ s: ' ', g: -1 });
      cells.push({ s: figs.get(order[next])!, g: order[next] });
      lastG = order[next];
      next++;
      prevG = -1;
    }
  };
  // (right edge of a glyph, or of a figurine made of merged glyphs)
  const right = (g: number) => l.glyphs[g + (spans.get(g) ?? 1) - 1].x1;
  // "h1= 6.f7" for "h1=♕ 6.f7": the model omitted the promotion figurine and wrote the space before it, so
  // "♕6.f7" would split the line. Move the space to the largest ink gap among the previous glyph, pending
  // figurines, and the next glyph; returns up to where pending figurines are written before the space
  const spaceAt = (i: number): number => {
    let j = i + 1;
    while (j < l.chars.length && l.chars[j].ch === ' ') j++;
    const gn = j < l.chars.length ? (host.get(l.assign[j]) ?? l.assign[j]) : -1;
    if (lastG < 0 || gn <= lastG) return -1;
    const chain = [lastG, ...order.slice(next).filter((f) => f > lastG && f < gn), gn];
    const gap = (t: number) => l.glyphs[chain[t + 1]].x0 - right(chain[t]);
    let best = 0;
    for (let t = 1; t < chain.length - 1; t++) if (gap(t) > gap(best)) best = t;
    return best ? chain[best] + 1 : -1;
  };
  l.chars.forEach((ch, i) => {
    const g = host.get(l.assign[i]) ?? l.assign[i];
    if (ch.ch === ' ') {
      flush(spaceAt(i));
      if (cells.length && last() !== ' ') cells.push({ s: ' ', g: -1 });
      return;
    }
    if (figs.has(g)) {
      // ("12.♘f3": the period is kept, before the figurine)
      if ((ch.ch === '.' || ch.ch === '…') && next < order.length && order[next] === g) cells.push({ s: ch.ch, g: -1 });
      flush(g + 1);
      // "21.♗f3" with "f" touching "3" (one glyph): the model reads "f3" and alignment assigns "f" to the
      // figurine. File letter over the figurine followed immediately by a rank digit on another glyph: it is the move's file
      // (unless a square follows the digit: in "31.♖6h2" or "♘1xd2" the digit is the source rank, and the letter
      // is the figurine itself misread as a letter; keeping it turned the move into "♖g6h2" and broke the line)
      const after = l.chars[i + 1];
      const ga = after ? (host.get(l.assign[i + 1]) ?? l.assign[i + 1]) : -1;
      const square = /^x?[a-h][1-8]/.test(l.chars.slice(i + 2, i + 5).map((c) => c.ch).join(''));
      if (/^[a-h]$/.test(ch.ch) && after && /^[1-8]$/.test(after.ch) && !square && ga >= 0 && ga !== g && !figs.has(ga)) cells.push({ s: ch.ch, g: -1 });
      return;
    }
    flush(g);
    // letter missed by the reader along with the preceding space ("♘db6 Now," -> "♘db6ow,"): the glyph after the last
    // inked cell received no character, has letter height, the character's glyph starts after it (not in
    // "Chapter Guide", where "p" touching the underline spans the full line width), and the gap before
    // it is a word space. Keep the space, otherwise the move merges into the word and is lost
    const k = lastG + (spans.get(lastG) ?? 1);
    if (lastG >= 0 && g > k && last() !== ' ' && !l.glyphs[k].chars.length && l.glyphs[k].y1 - l.glyphs[k].y0 + 1 >= LOST_LETTER_H * l.em && l.glyphs[g].x0 > l.glyphs[k].x0) {
      const gap = l.glyphs[k].x0 - l.glyphs[k - 1].x1;
      if (gap >= LOST_LETTER_MIN_GAP * l.em && gap >= LOST_LETTER_GAP * wordGap(l, host, spans)) cells.push({ s: ' ', g: -1 });
    }
    // "23.a4!N a6": "N" (novelty) attached to a move, followed by an ink gap the model did not emit
    if (prevG >= 0 && g !== prevG && /[a-h]/.test(ch.ch) && /[KQRBN]/.test(last()) && /[!?+#\d]/.test(cells[cells.length - 2]?.s ?? '') && l.glyphs[g].x0 - l.glyphs[prevG].x1 >= 0.15 * l.em) {
      cells.push({ s: ' ', g: -1 });
    }
    cells.push({ s: ch.ch, g });
    prevG = g;
    if (g >= 0) lastG = g;
  });
  flush(Infinity);
  if (!figs.size) return cells;
  // post-processing fixes around figurines in the text (each cell is one character)
  let cs = cells;
  const each = (re: RegExp, fn: (m: RegExpExecArray, drop: Set<number>) => void) => {
    const t = cs.map((c) => (c.s.length === 1 ? c.s : '\u0000')).join('');
    const drop = new Set<number>();
    for (let m = re.exec(t); m; m = re.exec(t)) fn(m, drop);
    if (drop.size) cs = cs.filter((_, i) => !drop.has(i));
  };
  // attach the figurine to its move ("♘ c7" -> "♘c7"), not to the next move number ("h1=♕ 6.f7")
  each(new RegExp(`${FIG_SRC}( +)(?=x?[a-h1-8])(?!\\d+(?:\\.|…))`, 'g'), (m, drop) => {
    for (let k = 0; k < m[1].length; k++) drop.add(m.index + 1 + k);
  });
  // "7. ♗xh6", "6... ♘h6": remove the space between the move number and the figurine (the model inserts it where it didn't
  // read the figurine; the parser expects "7.♗xh6", as in digital books)
  each(new RegExp(`\\d(?:\\.{1,3}|…|\\.…)( +)${FIG_SRC}`, 'g'), (m, drop) => {
    for (let k = 0; k < m[1].length; k++) drop.add(m.index + m[0].length - 1 - m[1].length + k);
  });
  // "xxc8" = xc8 (spurious character over the figurine that spilled onto the adjacent glyph)
  each(new RegExp(`${FIG_SRC}[x×]([x×])(?=[a-h][1-8])`, 'g'), (m, drop) => {
    drop.add(m.index + m[0].length - 1);
  });
  // "cl" = c1 after a figurine
  each(new RegExp(`${FIG_SRC}[a-h]?[1-8]?[x×]?[a-h]([lI])(?![a-z\\d])`, 'g'), (m) => {
    cs[m.index + m[0].length - 1].s = '1';
  });
  // promotion: "e8= ♕ ♖xe8" -> "e8=♕ ♖xe8"
  each(new RegExp(`[a-h][18]=( +)${FIG_SRC}(?![a-h1-8x])`, 'g'), (m, drop) => {
    for (let k = 0; k < m[1].length; k++) drop.add(m.index + 3 + k);
  });
  return cs;
}

/** Text of a line (for tests and metrics). */
export function lineText(l: PLine, figs: Map<number, string> = new Map(), spans: Map<number, number> = new Map()): string {
  return lineCells(l, figs, spans)
    .map((c) => c.s)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface PWord {
  text: string;
  /** in the page image (pixels) */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** stroke width of its letters (pixels), 0 if unmeasured */
  sw: number;
  /** the same without the move number at the start of the word ("7...", "12."), when both the number and something
   * else were measured (see `ppItems`) */
  swMove?: number;
}

/** Words of a line with their page positions (derived from their glyphs). */
export function lineWords(l: PLine, figs: Map<number, string> = new Map(), spans: Map<number, number> = new Map()): PWord[] {
  const cells = lineCells(l, figs, spans);
  const words: PWord[] = [];
  let cur: Cell[] = [];
  const end = () => {
    if (!cur.length) return;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const sws: number[] = [];
    // (the move number at the start of the word, "7...", "12.", and the weight of the remaining glyphs)
    let num = 0;
    while (num < cur.length && /^\d$/.test(cur[num].s)) num++;
    if (num >= cur.length || !/^[.…]/.test(cur[num].s)) num = 0;
    const rest: number[] = [];
    let numbered = false;
    const seen = new Set<number>();
    for (const [i, c] of cur.entries()) {
      if (c.g < 0 || seen.has(c.g)) continue;
      seen.add(c.g);
      const n = spans.get(c.g) ?? 1;
      for (let k = c.g; k < c.g + n; k++) {
        const g = l.glyphs[k];
        x0 = Math.min(x0, g.x0);
        x1 = Math.max(x1, g.x1);
        y0 = Math.min(y0, g.y0);
        y1 = Math.max(y1, g.y1);
      }
      // (piece figurines and punctuation do not reflect letter stroke width)
      const g = l.glyphs[c.g];
      if (!figs.has(c.g) && g.sw > 0 && g.y1 - g.y0 + 1 >= 0.3 * l.em) {
        sws.push(g.sw);
        if (i < num) numbered = true;
        else rest.push(g.sw);
      }
    }
    if (x1 >= x0) {
      const median = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
      const w: PWord = { text: cur.map((c) => c.s).join(''), x0: l.box.x0 + x0, y0: l.box.y0 + y0, x1: l.box.x0 + x1 + 1, y1: l.box.y0 + y1 + 1, sw: sws.length ? median(sws) : 0 };
      if (numbered && rest.length) w.swMove = median(rest);
      words.push(w);
    }
    cur = [];
  };
  for (const c of cells) {
    if (c.s === ' ') end();
    else cur.push(c);
  }
  end();
  return words;
}
