/**
 * Diagrams rendered with a chess font (Alpha, Merida, Leipzig, etc.): each
 * rank of the board is text ("+l+ +", "PzP"), so the position is read exactly without image recognition.
 * Also extracts the exercise number next to the board, the header above it (players, site, year), and the
 * side-to-move indicator (small symbol on the right side: high for Black, low for White).
 */
import type { BookDiagram } from '../../core/bookparse.ts';

export type Item = { str: string; x: number; y: number; w: number; size: number; font: string; diagram?: BookDiagram; systemOcr?: boolean };

/** Alpha/Merida font mapping: lowercase on light squares, uppercase on dark squares. */
const PIECE: Record<string, string> = { p: 'P', n: 'N', b: 'B', r: 'R', q: 'Q', k: 'K', o: 'p', m: 'n', v: 'b', t: 'r', w: 'q', l: 'k' };
const EMPTY_LIGHT = new Set([' ', '*']);
const EMPTY_DARK = new Set(['+']);
const BOARD_RE = /^[ +*pnbrqkomvtwlPNBRQKOMVTWL1-9!"#$%&'()/:;<=>?@[\]À-Ïà-ï]+$/;
/** Alpha border glyphs: right "3" (top), "5", "9" (bottom); left "1", "4", "7" and rank numbers À…Ç. */
const RIGHT_EDGE = new Set(['3', '5', '9']);
const LEFT_EDGE = /^[147À-Ç]$/;

/** "symbol" fonts map glyphs into the U+F0xx range: map them back to the font's ASCII letters. */
const unPua = (s: string) => s.replace(/[-]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xf000));

type Cell = { x: number; y: number; c: string; item: Item };
type Seg = { y: number; cells: Cell[]; x0: number; x1: number };

const isSquare = (c: string) => EMPTY_LIGHT.has(c) || EMPTY_DARK.has(c) || c in PIECE || c.toLowerCase() in PIECE;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/** Diagrams on a page and the remaining text spans (excluding those belonging to the diagrams). */
export function findDiagrams(items: Item[]): { diagrams: Item[]; rest: Item[] } {
  // by font and size: two boards on the same page can have different cell sizes (15 and 18pt)
  const byFont = new Map<string, Item[]>();
  for (const it of items) {
    const key = `${it.font}|${Math.round(it.size)}`;
    const list = byFont.get(key) ?? [];
    list.push(it);
    byFont.set(key, list);
  }
  const used = new Set<Item>();
  const diagrams: Item[] = [];
  for (const list of byFont.values()) {
    const board = list.filter((it) => BOARD_RE.test(unPua(it.str)));
    const chars = (xs: Item[]) => xs.reduce((n, it) => n + it.str.length, 0);
    if (board.length < 8 || chars(board) < chars(list) * 0.9) continue;
    const cell = median(board.map((it) => it.w / Math.max(1, it.str.length)));
    if (!(cell > 2)) continue;
    // group cells (one per character) into rows, and each row into runs where cells are close together
    const cells: Cell[] = [];
    for (const it of board) {
      const s = unPua(it.str);
      const cw = it.w / Math.max(1, s.length);
      for (let i = 0; i < s.length; i++) cells.push({ x: it.x + i * cw, y: it.y, c: s[i], item: it });
    }
    cells.sort((a, b) => b.y - a.y || a.x - b.x);
    const segs: Seg[] = [];
    for (const c of cells) {
      // two side-by-side boards (exercise pages): the right border of one is ~2 cells from the left border
      // of the other; a gap wider than one cell after a right border or before a left border keeps their rows separate
      const apart = (s: Seg) => c.x - s.x1 > cell * 1.5 && (RIGHT_EDGE.has(s.cells[s.cells.length - 1].c) || LEFT_EDGE.test(c.c));
      const row = segs.filter((s) => Math.abs(s.y - c.y) < cell * 0.3 && c.x - s.x1 < cell * 2.5 && c.x - s.x1 > -cell * 0.5 && !apart(s));
      const s = row[row.length - 1];
      if (s) {
        s.cells.push(c);
        s.x1 = c.x;
      } else segs.push({ y: c.y, cells: [c], x0: c.x, x1: c.x });
    }
    // group runs into columns: link each run to the one directly below it (one-cell spacing, x-axis overlap)
    const taken = new Set<Seg>();
    for (const top of segs) {
      if (taken.has(top)) continue;
      const block = [top];
      for (;;) {
        const prev = block[block.length - 1];
        const next = segs.find((s) => !taken.has(s) && !block.includes(s) && prev.y - s.y > cell * 0.75 && prev.y - s.y < cell * 1.3 && Math.min(prev.x1, s.x1) - Math.max(prev.x0, s.x0) > -cell * 0.5);
        if (!next) break;
        block.push(next);
      }
      const d = readBoard(block, cell);
      if (!d) continue;
      for (const s of block) taken.add(s);
      for (const s of block) for (const c of s.cells) used.add(c.item);
      diagrams.push(d);
    }
  }
  if (!diagrams.length) return { diagrams, rest: items };
  return { diagrams, rest: annotateDiagrams(diagrams, items, used) };
}

/**
 * Number, heading, and side-to-move marker around each board (including image diagrams): kept on the
 * diagram and removed from the returned text. `used`: items already belonging to boards.
 */
const MOVE_LINE_RE = /(?:^|\s)\d{1,3}\s*(?:\.{1,3}|…)\s*(?:[KQRBN♔-♟\uE000-\uF1FF]?[a-h]?[1-8]?[x×]?[a-h][1-8]|O-O|0-0)(?![a-z\d])/;
const MOVE_AFTER_NUM_RE = /^(?:\.{2,3}|…)?\s*(?:[KQRBN♔-♟\uE000-\uF1FF]?[a-h]?[1-8]?[x×]?[a-h][1-8]|O-O|0-0)(?![a-z\d])/;

/**
 * Is the number `it` a move number in a move line ("26. cxd5", "28. e5") rather than a diagram label? Only check the
 * line around the diagram (`left`, `right`): on a two-column page, moves in the adjacent column at the same height
 * do not make the label a move number.
 */
function isMoveNum(it: Item, near: Item[], cell: number, left: number, right: number): boolean {
  const row = near.filter((o) => Math.abs(o.y - it.y) < cell * 0.4 && o.x + o.w > left - cell * 3 && o.x < right + cell * 1.5).sort((a, b) => a.x - b.x);
  const text = row.map((o) => o.str).join(' ').replace(/\s+/g, ' ').trim();
  if (MOVE_LINE_RE.test(text)) return true;
  const idx = row.indexOf(it);
  const next = idx >= 0 ? row[idx + 1] : undefined;
  return Boolean(next && next.x - (it.x + it.w) < cell * 1.5 && MOVE_AFTER_NUM_RE.test(next.str.trim()));
}

export function annotateDiagrams(diagrams: Item[], items: Item[], used = new Set<Item>()): Item[] {
  // typical font size of the page
  const sizes = items.map((it) => it.size).sort((a, b) => a - b);
  const textSize = sizes.length ? sizes[sizes.length >> 1] : 0;
  for (const d of diagrams) {
    const cell = d.size;
    const left = d.x;
    const right = d.x + d.w;
    const top = d.y;
    const bottom = d.y - 9 * cell;
    const near = items.filter((it) => !used.has(it) && it.str.trim());
    // image diagram: the number is often below the board, with side to move ("19. White to move"); side to move also from
    // a "Position after White's 26th move" line slightly above or below
    if (d.diagram?.id !== undefined) {
      if (below(d, near, used)) continue;
      const around = near.filter((it) => it.y > d.y - 8 * cell - cell * 2 && it.y < d.y + cell * 2 && it.x + it.w > d.x - cell && it.x < d.x + d.w + cell);
      for (const y0 of [...new Set(around.map((it) => Math.round(it.y)))]) {
        const line = around.filter((it) => Math.abs(it.y - y0) < cell * 0.4).sort((a, b) => a.x - b.x);
        const t = turnOf(line.map((it) => it.str).join(' '));
        if (t) {
          d.diagram.turn = t;
          break;
        }
      }
    }
    const marker = near.find((it) => unPua(it.str).trim().length <= 2 && !/\d/.test(it.str) && it.x >= right - cell * 0.8 && it.x <= right + cell * 2.5 && it.y > bottom && it.y < top);
    if (marker) {
      used.add(marker);
      d.diagram!.turn = marker.y > (top + bottom) / 2 ? 'b' : 'w';
    }
    // "W" / "B" to the left of the board (side-to-move indicator); otherwise it stayed in the text and attached to the
    // following move ("B 18 … ♗xb2")
    const letter = marker ? undefined : near.find((it) => /^[WB]$/.test(it.str.trim()) && it.x + it.w <= left + cell * 0.3 && it.x >= left - cell * 2.5 && it.y > bottom && it.y < top);
    if (letter) {
      used.add(letter);
      d.diagram!.turn = letter.str.trim() === 'B' ? 'b' : 'w';
    }
    // number to the left of the board, otherwise above it (the closest one)
    // (image diagram: only with a dot or parentheses, "26.", "(26)"; a bare number there is usually a move or page number)
    // ("7)" closing a parenthesis from the preceding word is a text reference, "…3 exd5 (Diagram 7)", not
    // an exercise number)
    const reference = (it: Item) => {
      const i = items.indexOf(it);
      return /^\d+\)$/.test(it.str.trim()) && i > 0 && /\([^)]*$/.test(items[i - 1].str.trim());
    };
    const num = (it: Item) => !used.has(it) && !reference(it) && (d.diagram?.id !== undefined ? /^(?:\(\d{1,4}\)|\d{1,4}[.)])$/ : /^\(?\d{1,4}[.)]?$/).test(it.str.trim());
    const dist = (a: Item, b: Item) => Math.hypot(a.x - left, a.y - top) - Math.hypot(b.x - left, b.y - top);
    const beside = near.filter((it) => num(it) && it.x + it.w <= left + cell * 0.3 && it.x >= left - cell * 5 && it.y > bottom && it.y <= top);
    // (above an image diagram only when very close: higher up is usually a move number in the text)
    const reach = d.diagram?.id !== undefined ? 1.2 : 3;
    const above = near.filter((it) => num(it) && it.y > top - cell * 0.3 && it.y <= top + cell * reach && it.x >= left - cell * 3 && it.x <= right + cell && !isMoveNum(it, near, cell, left, right));
    // (image-based page: also a bare number when large, ≥ 1.4x the page font size, next to the top
    // edge, left or right in the outer margin. Without it, solutions could not match their exercise in
    // scanned puzzle books. Also heavy font at any size, or bold ≥ 1.15, as the size measured by the
    // reader for two digits is unreliable)
    const big =
      d.diagram?.id !== undefined
        ? near.find((it) => !used.has(it) && it.font.startsWith('ocr') && /^\d{1,4}$/.test(it.str.trim()) && (it.size >= 1.4 * textSize || /^ocr-h/.test(it.font) || (/^ocr-b/.test(it.font) && it.size >= 1.15 * textSize)) && it.y >= top - cell * 1.6 && it.y <= top + cell * 0.5 && ((it.x + it.w <= left + cell * 0.3 && it.x >= left - cell * 3) || (it.x >= right - cell * 0.3 && it.x <= right + cell * 3)))
        : undefined;
    const label = (beside.length ? beside : above).sort(dist)[0] ?? big;
    if (!label) continue;
    used.add(label);
    d.diagram!.label = label.str.replace(/\D/g, '');
    const cap = near
      .filter((it) => !used.has(it) && it.y > top - cell * 0.2 && it.y <= top + cell * 2.2 && it.x + it.w > left - cell * 3 && it.x < right + cell * 1.5)
      .sort((a, b) => b.y - a.y || a.x - b.x);
    if (cap.length) {
      const y0 = cap[0].y;
      const line = cap.filter((it) => Math.abs(it.y - y0) < cell * 0.4);
      let text = '';
      let end = -Infinity;
      for (const it of line) {
        text += (text && it.x - end > it.size * 0.18 && !/\s$/.test(text) && !/^\s/.test(it.str) ? ' ' : '') + it.str;
        end = it.x + it.w;
      }
      // move line directly above a diagram ("25...cxd5 26.cxd5 Bd7 27.f5 exf5 28.e5"): belongs to the game, not a caption
      if (!MOVE_LINE_RE.test(text)) {
        for (const it of line) used.add(it);
        d.diagram!.caption = text.replace(/\s+/g, ' ').replace(/\s+,/g, ',').replace(/^\d{1,4}[.)]\s*/, '').trim();
      }
    }
  }
  return items.filter((it) => !used.has(it));
}

/** Side to move from caption: "White to move", "Black to play", "Παίζει ο Μαύρος". */
export function turnOf(text: string): 'w' | 'b' | null {
  // "Position after White's 26th move": the other side is to move
  const after = /\b(?:position\s+)?after\s+(white|black)['’]?s\b/i.exec(text);
  if (after) return after[1].toLowerCase() === 'white' ? 'b' : 'w';
  // "Diagram 7 (B)": the letter in parentheses
  const diagTurn = /\bDiagram\s+\d{1,4}\s*\(([WB])\)/.exec(text);
  if (diagTurn) return diagTurn[1] === 'W' ? 'w' : 'b';
  if (/\b(white|weiß|weiss)\b[^.]{0,20}\b(to (move|play)|zieht|am zug)|(παίζει|παίζουν) (ο |τα )?λευκ/i.test(text)) return 'w';
  if (/\b(black|schwarz)\b[^.]{0,20}\b(to (move|play)|zieht|am zug)|(παίζει|παίζουν) (ο |τα )?μαύρ/i.test(text)) return 'b';
  return null;
}

/**
 * Number and caption below an image diagram: the first line within 2.2 squares below, aligned over the board on the
 * x-axis, starting with a number and a dot or parentheses (not "14 Nc5": that is move text).
 */
function below(d: Item, near: Item[], used: Set<Item>): boolean {
  const cell = d.size;
  const bottom = d.y - 8 * cell;
  const cand = near.filter((it) => !used.has(it) && it.y < bottom && it.y > bottom - cell * 2.2 && it.x + it.w > d.x && it.x < d.x + d.w).sort((a, b) => b.y - a.y || a.x - b.x);
  if (!cand.length) return false;
  const y0 = cand[0].y;
  const line = cand.filter((it) => Math.abs(it.y - y0) < cell * 0.4);
  const text = line.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim();
  const m = /^\(?(\d{1,4})\s?[.)]\s*(.*)$/.exec(text);
  // after the number: nothing or text ("White to move"), not a move ("8 ... Nxe5", "14. Nc5")
  if (!m || (m[2] && !/^[A-Za-zΑ-Ωα-ωά-ώ]/.test(m[2])) || /^(?:[KQRBN]?[a-h]?x?[a-h][1-8]|O-O)/.test(m[2])) return false;
  for (const it of line) used.add(it);
  d.diagram!.label = m[1];
  d.diagram!.caption = m[2].trim();
  d.diagram!.turn = turnOf(m[2]) ?? d.diagram!.turn;
  return true;
}

/** Eight ranks of squares (with or without a border) into a position; `null` if not a board. */
function readBoard(block: Seg[], cell: number): Item | null {
  const ranks = block.filter((s) => s.cells.some((c) => isSquare(c.c) && c.c !== ' ') || s.cells.filter((c) => isSquare(c.c)).length >= 6);
  if (ranks.length !== 8) return null;
  // x of the a-file: from the left border, otherwise from the first square (checking square colors)
  const borders = ranks.filter((s) => !isSquare(s.cells[0].c)).map((s) => s.cells[0].x);
  const firstSq = Math.min(...ranks.map((s) => s.cells.find((c) => isSquare(c.c))?.x ?? Infinity));
  const starts = borders.length >= 4 ? [median(borders) + cell] : [firstSq, firstSq - cell, firstSq - 2 * cell];
  // coordinates on the left border (À…Ç = 1…8): flipped board when 1 is at the top
  const coord = ranks[0].cells.find((c) => c.c >= 'À' && c.c <= 'Ç');
  const flipped = coord ? coord.c === 'À' : false;
  let best: { placement: string; bad: number } | null = null;
  for (const xa of starts) {
    const grid: string[][] = Array.from({ length: 8 }, () => Array(8).fill(''));
    let bad = 0;
    let off = false;
    ranks.forEach((s, ri) => {
      for (const c of s.cells) {
        if (!isSquare(c.c)) continue;
        const col = Math.round((c.x - xa) / cell);
        if (col < 0 || col > 7) {
          if (c.c !== ' ') off = true;
          continue;
        }
        const r = flipped ? ri : 7 - ri;
        const f = flipped ? 7 - col : col;
        const dark = (f + r) % 2 === 0;
        const piece = PIECE[c.c] ?? PIECE[c.c.toLowerCase()];
        const darkGlyph = EMPTY_DARK.has(c.c) || (piece !== undefined && c.c !== c.c.toLowerCase());
        if (darkGlyph !== dark && c.c !== ' ') bad++;
        if (piece) grid[7 - r][f] = piece;
      }
    });
    if (off) continue;
    const placement = grid.map((row) => row.map((p) => p || '1').join('').replace(/1+/g, (m) => String(m.length))).join('/');
    if (!best || bad < best.bad) best = { placement, bad };
  }
  if (!best || !validPlacement(best.placement)) return null;
  const top = ranks[0].y + cell;
  return {
    str: '\u0001',
    x: starts[0],
    y: top,
    w: cell * 8,
    size: cell,
    font: '#diagram',
    diagram: { placement: best.placement, turn: null, label: null, caption: '', x: starts[0], y: top },
  };
}

/** One king per color, up to 16 pieces per side, no pawns on the 1st/8th rank. */
export function validPlacement(placement: string): boolean {
  const rows = placement.split('/');
  if (rows.length !== 8) return false;
  const count = (re: RegExp) => (placement.match(re) ?? []).length;
  if (count(/K/g) !== 1 || count(/k/g) !== 1) return false;
  if (count(/[PNBRQK]/g) > 16 || count(/[pnbrqk]/g) > 16 || count(/P/g) > 8 || count(/p/g) > 8) return false;
  return !/[Pp]/.test(rows[0]) && !/[Pp]/.test(rows[7]);
}
