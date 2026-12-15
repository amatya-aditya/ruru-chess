/**
 * Evaluation symbols drawn as small inline images in the text (±, ⩲, ⩱, ∓, ↑,
 * →, ⇄, □ are absent from PDF text and appear only as 12×13 etc. images). Shape-based recognition rather
 * than template matching so it works across any book: horizontal bars, the vertical stem of "+", arrows, ∞ loops.
 */

export interface SymbolBitmap {
  w: number;
  h: number;
  /** grayscale, 0 = black */
  px: Uint8Array;
}

/** The character understood by bookparse (nagsOf), or null for a non-symbol image. */
export function symbolOf(img: SymbolBitmap): string | null {
  const { w, h, px } = img;
  if (w < 4 || h < 4 || w > 48 || h > 48) return null;
  const dark = (x: number, y: number) => px[y * w + x] < 160;
  let x0 = w;
  let x1 = -1;
  let y0 = h;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (dark(x, y)) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  if (x1 < 0) return null;
  const W = x1 - x0 + 1;
  const H = y1 - y0 + 1;
  const row = (y: number) => {
    let n = 0;
    let first = -1;
    let last = -1;
    // largest contiguous dark run: a bar is a single line, not scattered pixels (the loops of ∞)
    let run = 0;
    let maxRun = 0;
    for (let x = x0; x <= x1; x++)
      if (dark(x, y)) {
        n++;
        if (first < 0) first = x;
        last = x;
        maxRun = Math.max(maxRun, ++run);
      } else run = 0;
    return { n, first, last, maxRun };
  };
  const rows = Array.from({ length: H }, (_, i) => row(y0 + i));
  let filled = 0;
  for (const r of rows) filled += r.n;
  // filled square (e.g., ■): not a symbol
  if (filled > 0.75 * W * H) return null;
  // hollow outlined square: □ (only move)
  const hollow = rows.slice(2, -2).filter((r) => r.n > 0 && r.n <= 4 && r.first - x0 <= 1 && x1 - r.last <= 2).length;
  if (W >= 8 && H >= 8 && Math.abs(W - H) <= 3 && hollow >= 0.6 * (H - 4) && rows[0].n >= 0.7 * W) return '□';

  // vertical arrow (↑ initiative): tall and narrow, tip (widest rows) at top or bottom
  if (H >= 1.6 * W) {
    const top = rows.slice(0, Math.ceil(H / 3)).reduce((m, r) => Math.max(m, r.n), 0);
    const bottom = rows.slice(-Math.ceil(H / 3)).reduce((m, r) => Math.max(m, r.n), 0);
    const mid = rows[Math.floor(H / 2)].n;
    if (top > mid + 1 && top >= bottom) return '↑';
    if (bottom > mid + 1) return '↓';
    return null;
  }

  const isBar = rows.map((r) => r.maxRun >= 0.6 * W);
  const bars: Array<[number, number]> = [];
  for (let i = 0; i < H; i++) {
    if (!isBar[i]) continue;
    let j = i;
    while (j + 1 < H && isBar[j + 1]) j++;
    bars.push([i, j]);
    i = j;
  }
  // "shaft" row: few dark pixels, near the middle
  const centre = (W - 1) / 2;
  const axis = (i: number) => {
    const r = rows[i];
    if (!r || isBar[i] || r.n === 0 || r.n > Math.max(3, 0.34 * W)) return false;
    return Math.abs((r.first + r.last) / 2 - x0 - centre) <= 0.25 * W;
  };

  // horizontal arrow(s): wide, tips at the ends outside the bars
  if (W >= 1.25 * H && bars.length >= 1 && bars.length <= 2) {
    const heads = (b: [number, number]) => {
      // dark pixels in rows adjacent to the arrow shaft row, on the left or right
      let left = 0;
      let right = 0;
      for (let i = Math.max(0, b[0] - 3); i <= Math.min(H - 1, b[1] + 3); i++) {
        if (isBar[i]) continue;
        const r = rows[i];
        if (!r.n) continue;
        const mx = (r.first + r.last) / 2 - x0;
        if (mx > 0.6 * W) right++;
        else if (mx < 0.4 * W) left++;
      }
      return { left, right };
    };
    const hs = bars.map(heads);
    if (bars.length === 1 && hs[0].right >= 2 && hs[0].left === 0) return '→';
    if (bars.length === 1 && hs[0].left >= 2 && hs[0].right === 0) return '←';
    if (bars.length === 2 && ((hs[0].right >= 1 && hs[1].left >= 1) || (hs[0].left >= 1 && hs[1].right >= 1))) return '⇄';
  }

  // ∞ over bars: compensation (two or more dark runs per row above the bars)
  if (bars.length >= 1 && bars[0][0] >= 4) {
    let loops = 0;
    for (let i = 0; i < bars[0][0]; i++) {
      let runs = 0;
      for (let x = x0, prev = false; x <= x1; x++) {
        const d = dark(x, y0 + i);
        if (d && !prev) runs++;
        prev = d;
      }
      if (runs >= 3) loops++;
    }
    if (loops >= 2) return '©';
  }

  // symbols made of "+" and bars, top to bottom: P = row crossed by the stem ("+"), B = plain bar
  const seq = bars
    .map(([a, b]) => {
      const above = axis(a - 1) || axis(a - 2);
      const below = axis(b + 1) || axis(b + 2);
      return above && below ? 'P' : 'B';
    })
    .join('');
  // the stem must account for all remaining dark pixels (otherwise it is not this kind of symbol, e.g., a letter)
  // (rows directly above/below a bar are its anti-aliased edge: allowed)
  const fringe = (i: number) => isBar[i - 1] || isBar[i + 1];
  const stray = rows.some((r, i) => r.n > 0 && !isBar[i] && !axis(i) && !fringe(i));
  if (stray) return null;
  return { PB: '±', BP: '∓', PBB: '⩲', BBP: '⩱', BB: '=', P: '+' }[seq] ?? null;
}
