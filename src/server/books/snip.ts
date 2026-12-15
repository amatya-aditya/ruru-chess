/**
 * PDF view "snip" (PdfPanel → POST /api/book/snip-import): one or more user-cropped regions across consecutive
 * pages are processed like pages of a scanned book. Each snip becomes a single page in a small temporary image-only
 * PDF, and `readPdfBook` parses it just like any scanned page (image reader or Windows OCR, piece symbols, diagrams
 * inside the snip, games continuing onto the next snip), requiring no changes to book parsing.
 */
import zlib from 'node:zlib';
import type { BookOptions, BookParagraph, BookResult } from '../../core/bookparse.ts';
import { moveTokens } from '../../core/bookquality.ts';
import { START_FEN } from '../../core/chess.ts';
import type { Game, GameNode } from '../../core/game.ts';
import { validPlacement } from './diagrams.ts';
import { parseWithBoards, type BookBoards } from './pieces.ts';
import type { Gray } from './vision.ts';

/** Resolution of a snip (pixels per inch) for sizing its PDF page: clamped to reasonable bounds. */
export const snipDpi = (dpi: unknown): number => Math.min(400, Math.max(100, Number(dpi) || 200));

/**
 * Snips as a PDF, one per page in order: the full-page grayscale image (FlateDecode), with
 * page size in pt derived from its resolution (`dpi`).
 */
export function snipPdf(snips: Array<{ img: Gray; dpi: number }>): Buffer {
  const objs: Array<Array<string | Buffer>> = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    [`<< /Type /Pages /Kids [${snips.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${snips.length} >>`],
  ];
  snips.forEach(({ img, dpi }, i) => {
    const o = 3 + i * 3;
    const w = ((img.w * 72) / dpi).toFixed(2);
    const h = ((img.h * 72) / dpi).toFixed(2);
    const ops = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    const data = zlib.deflateSync(img.px);
    objs.push(
      [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${o + 2} 0 R >> >> /Contents ${o + 1} 0 R >>`],
      [`<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`],
      [`<< /Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.length} >>\nstream\n`, data, '\nendstream'],
    );
  });
  const chunks: Buffer[] = [];
  let size = 0;
  const put = (p: string | Buffer) => {
    const b = typeof p === 'string' ? Buffer.from(p, 'latin1') : p;
    chunks.push(b);
    size += b.length;
  };
  put('%PDF-1.4\n');
  const offsets = objs.map((parts, i) => {
    const at = size;
    put(`${i + 1} 0 obj\n`);
    parts.forEach(put);
    put('\nendobj\n');
    return at;
  });
  const xref = size;
  put(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(chunks);
}

/**
 * "From board position": before the snip paragraphs, prepend a diagram with the `startFen` position so
 * their moves are parsed from it. Without `id` (not an image diagram: the parser trusts it like digital
 * book diagrams), with the side to move from the FEN and the FEN itself (`fen`: castling rights, en
 * passant, and the board's move number when the text does not number the first move).
 */
export function fromPosition(paragraphs: BookParagraph[], startFen: string): BookParagraph[] {
  const fen = startFen.trim().split(/\s+/).join(' ');
  const [placement, turn] = fen.split(' ');
  const start: BookParagraph = {
    page: paragraphs[0]?.page ?? 1,
    indent: 0,
    heading: false,
    caption: false,
    runs: [],
    text: '',
    diagram: { placement, turn: turn === 'b' ? 'b' : 'w', label: null, caption: '', fen },
  };
  return [start, ...paragraphs];
}

/**
 * How well a snip's moves were read: the plies in the games (and their variations) and the square
 * tokens left behind in comments (moves that did not enter the tree).
 */
export function snipScore(games: Game[]): { plies: number; stray: number } {
  let plies = 0;
  let stray = 0;
  const walk = (n: GameNode) => {
    stray += moveTokens(n.comment).squares + moveTokens(n.preComment).squares;
    for (const c of n.children) {
      plies++;
      walk(c);
    }
  };
  for (const g of games) walk(g.root);
  return { plies, stray };
}

/**
 * Reading stopped early: more move-like words (at least 4) remained in comments than moves in the
 * tree ("1.e4 e5" followed by the rest as a comment, due to unread piece symbols).
 */
export const stoppedEarly = (s: { plies: number; stray: number }): boolean => s.stray >= 4 && s.stray > s.plies;

export type StartMode = 'auto' | 'board' | 'start';

const MOVE_TEXT_RE = /(?:^|[\s(.…])(?:[KQRBNΡΒΠΑΙ♔-♟\uE000-\uE0FF\uF100-\uF1FF]?[a-h]?[1-8]?x?[a-h][1-8]|O-O|0-0)(?![a-z\d])/;
const FIRST_NUM_MOVE_RE = /(?:^|[\s(])(\d+)(\.{1,3})\s*(?:[KQRBNΡΒΠΑΙ♔-♟\uE000-\uE0FF\uF100-\uF1FF]?[a-h]?[1-8]?x?[a-h][1-8]|O-O|0-0)(?![a-z\d])/;

const TABLE_CASTLE_RE = /^([Oo0])[-–—−]?([Oo0])(?:[-–—−]?([Oo0]))?([+#!?]*)$/;
const TABLE_MOVE_RE = /^(?:[\uE000-\uE0FF\uF100-\uF1FFKQRBNΡΒΠΑΙ♔-♟]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBNΒΠΑΙ\uE000-\uE0FF\uF100-\uF1FF])?|O-O(?:-O)?)[+#!?]*$/;
const TABLE_RESULT_RE = /^(?:1-0|0-1|1\/2-1\/2|½-½|\*)$/;
const TABLE_NOISE_RE = /^(?:\d{1,2}:\d{2}(?:\.\d+)?|[+-]\d+(?:\.\d+)?)$/;

function normalizeTableMove(tok: string): string | null {
  const m = TABLE_CASTLE_RE.exec(tok);
  if (m) return `${m[3] ? 'O-O-O' : 'O-O'}${m[4]}`;
  return TABLE_MOVE_RE.test(tok) ? tok : null;
}

/**
 * Converts a dotless 2-column move table (e.g., Lichess / Chess.com / live broadcast:
 * `1 e4 e6`, `Nf3 a6`, `3 d3 b5`) into a numbered stream (`1. e4 e6 2. Nf3 a6 3. d3 b5 ...`) so
 * `parseBook` can parse it normally. Used only as a Snip fallback when standard
 * parsing misses moves, so PDF/EPUB books are completely unaffected.
 */
export function normalizeMoveTable(paragraphs: BookParagraph[]): BookParagraph[] | null {
  const leadingDiagrams: BookParagraph[] = [];
  const parts: string[] = [];
  let result = '';
  let nextNum = 1;
  let matchedRows = 0;
  let totalMoves = 0;
  let firstPage = 1;

  for (const p of paragraphs) {
    if (p.diagram) {
      if (!matchedRows) leadingDiagrams.push(p);
      continue;
    }
    const raw = p.text
      .trim()
      // castling with spaces around the hyphen (e.g., "O - O" or "0 - 0 - 0")
      .replace(/\b([Oo0])\s*[-–—−]\s*([Oo0])(?:\s*[-–—−]\s*([Oo0]))?(?=$|[\s+#!?])/g, (_m, _a, _b, c) => (c ? 'O-O-O' : 'O-O'));
    if (!raw) continue;
    const toks = raw
      .split(/\s+/)
      .filter((t) => t && !TABLE_NOISE_RE.test(t));
    if (!toks.length) continue;
    if (toks.length === 1 && TABLE_RESULT_RE.test(toks[0])) {
      result = toks[0].replace('½-½', '1/2-1/2');
      continue;
    }

    let i = 0;
    let blackOnly = false;
    const mNum = /^(\d{1,3})(\.{1,3}|…)?$/.exec(toks[0]);
    if (mNum) {
      const n = parseInt(mNum[1], 10);
      if (n >= 1 && n <= 300) {
        nextNum = n;
        blackOnly = Boolean(mNum[2] && (mNum[2].length >= 2 || mNum[2] === '…'));
        i = 1;
        if (toks[i] === '...' || toks[i] === '…') {
          blackOnly = true;
          i++;
        }
      }
    } else if (toks[0] === '...' || toks[0] === '…') {
      blackOnly = true;
      i = 1;
    }

    const rawMoves = toks.slice(i);
    const moves = rawMoves.length >= 1 && rawMoves.length <= 2 ? rawMoves.map(normalizeTableMove) : null;
    if (moves && moves.every((m): m is string => m !== null)) {
      if (!matchedRows) firstPage = p.page || 1;
      if (blackOnly && moves.length === 1) {
        parts.push(`${nextNum}... ${moves[0]}`);
      } else {
        parts.push(`${nextNum}. ${moves.join(' ')}`);
      }
      nextNum++;
      matchedRows++;
      totalMoves += moves.length;
    }
  }

  if (matchedRows < 2 && totalMoves < 2) return null;
  if (result) parts.push(result);
  const combined = parts.join(' ');
  const row: BookParagraph = {
    page: firstPage,
    indent: 0,
    heading: false,
    caption: false,
    text: combined,
    runs: [{ text: combined, main: true }],
  };
  return [...leadingDiagrams, row];
}

/** `fen` is the starting position (same piece placement and side to move). */
export function isStartFen(fen: string): boolean {
  const parts = fen.trim().split(/\s+/);
  const sp = START_FEN.split(' ');
  return parts[0] === sp[0] && (parts[1] || 'w') === sp[1];
}

function hasLeadingDiagram(paragraphs: BookParagraph[]): boolean {
  for (const p of paragraphs) {
    if (p.diagram && validPlacement(p.diagram.placement)) return true;
    if (p.text && MOVE_TEXT_RE.test(p.text)) return false;
  }
  return false;
}

function startsCleanlyFromOne(paragraphs: BookParagraph[], games: Game[], plies: number): boolean {
  if (plies <= 0 || !games.length) return false;
  const g0 = games[0];
  if (g0.startFen && !isStartFen(g0.startFen)) return false;
  const m = FIRST_NUM_MOVE_RE.exec(paragraphs.map((p) => p.text).join(' '));
  return Boolean(m && m[1] === '1' && m[2] === '.');
}

const cloneParagraphs = (ps: BookParagraph[]): BookParagraph[] => ps.map((p) => (p.diagram ? { ...p, diagram: { ...p.diagram } } : p));
const cloneBoards = (r: BookBoards | null): BookBoards | null => (r ? { ...r, clusters: r.clusters.map((c) => ({ ...c })) } : null);

export interface StartParseResult {
  res: BookResult & { diagrams: number; verified: number };
  score: { plies: number; stray: number };
  usedBoard: boolean;
}

/**
 * Smart starting-position selection in Snip (`startMode`: `'auto'` [default] | `'board'` | `'start'`).
 * - `'start'` or empty/initial `startFen`: normal parse (`usedBoard: false`).
 * - `'board'`: force `fromPosition(paragraphs, startFen)` (`usedBoard: true`).
 * - `'auto'`: if the snips have their own diagram before the moves or start cleanly from `1.` in `START_FEN`,
 *   keep the normal parse; otherwise also try from `startFen` and pick it when it places strictly more
 *   legal moves (`>= 1`).
 */
export function resolveStartParse(
  paragraphs: BookParagraph[],
  boards: BookBoards | null,
  opts: BookOptions & { startFen?: string; startMode?: StartMode },
): StartParseResult {
  const { startFen: rawFen, startMode = 'auto', ...rawOpts } = opts;
  const bookOpts: BookOptions = { bareMin: 3, ...rawOpts };
  const fen = rawFen?.trim() ?? '';
  const parseWithFallback = (ps: BookParagraph[], b: BookBoards | null) => {
    const res = parseWithBoards(ps, b, bookOpts);
    const sc = snipScore(res.games);
    if (sc.plies > 0 && sc.stray === 0) return { res, score: sc };
    const tbl = normalizeMoveTable(ps);
    if (!tbl) return { res, score: sc };
    const tblRes = parseWithBoards(tbl, cloneBoards(b), bookOpts);
    const tblScore = snipScore(tblRes.games);
    return tblScore.plies > sc.plies ? { res: tblRes, score: tblScore } : { res, score: sc };
  };
  if (startMode === 'start' || !fen || isStartFen(fen)) {
    const out = parseWithFallback(paragraphs, boards);
    return { ...out, usedBoard: false };
  }
  if (startMode === 'board') {
    const out = parseWithFallback(fromPosition(paragraphs, fen), boards);
    return { ...out, usedBoard: true };
  }
  const baseP = cloneParagraphs(paragraphs);
  const baseOut = parseWithFallback(baseP, cloneBoards(boards));
  const base = baseOut.res;
  const baseScore = baseOut.score;
  const sync = (src: BookParagraph[]) => {
    for (let i = 0; i < paragraphs.length; i++) {
      if (paragraphs[i].diagram && src[i]?.diagram) paragraphs[i].diagram!.placement = src[i].diagram!.placement;
    }
  };
  if (baseScore.plies > 0 && (hasLeadingDiagram(baseP) || startsCleanlyFromOne(baseP, base.games, baseScore.plies))) {
    sync(baseP);
    return { res: base, score: baseScore, usedBoard: false };
  }
  const boardP = cloneParagraphs(paragraphs);
  const boardOut = parseWithFallback(fromPosition(boardP, fen), cloneBoards(boards));
  const fromBoard = boardOut.res;
  const boardScore = boardOut.score;
  if (boardScore.plies > 0 && (baseScore.plies === 0 || boardScore.plies > baseScore.plies)) {
    sync(boardP);
    return { res: fromBoard, score: boardScore, usedBoard: true };
  }
  sync(baseP);
  return { res: base, score: baseScore, usedBoard: false };
}
