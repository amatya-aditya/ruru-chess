/**
 * Τα ανοίγματα ECO για την καρτέλα «Ανοίγματα»: ως δέντρο κινήσεων (sunburst: κάθε κόμβος μετρά πόσες ονομασμένες
 * γραμμές έχει από κάτω) και ως οικογένειες (κάρτες: το όνομα πριν από το «:»).
 */
import { Position, START_FEN } from './chess.ts';
import type { OpeningInfo } from './eco.ts';
import { Game } from './game.ts';
import { writeGame } from './pgn.ts';

export interface OpeningNode {
  /** '' στη ρίζα */
  san: string;
  /** οι κινήσεις SAN από την αρχική θέση ως εδώ */
  moves: string[];
  /** ονομασμένες γραμμές σε αυτό το υποδέντρο (και αυτή που τελειώνει εδώ) */
  lines: number;
  /** η γραμμή που τελειώνει ακριβώς εδώ */
  opening: OpeningInfo | null;
  /** περισσότερες γραμμές πρώτα */
  children: OpeningNode[];
  parent: OpeningNode | null;
}

/** «1. e4 e5 2. Nf3» → ['e4', 'e5', 'Nf3'] */
export const sanMoves = (pgn: string): string[] => pgn.split(/\s+/).filter((t) => t && !/^\d+\.+$/.test(t));

export function openingTree(entries: readonly OpeningInfo[]): OpeningNode {
  const root: OpeningNode = { san: '', moves: [], lines: 0, opening: null, children: [], parent: null };
  for (const e of entries) {
    let n = root;
    n.lines++;
    for (const san of sanMoves(e.pgn)) {
      let c = n.children.find((x) => x.san === san);
      if (!c) n.children.push((c = { san, moves: [...n.moves, san], lines: 0, opening: null, children: [], parent: n }));
      c.lines++;
      n = c;
    }
    n.opening ??= e;
  }
  const sort = (n: OpeningNode) => {
    n.children.sort((a, b) => b.lines - a.lines);
    n.children.forEach(sort);
  };
  sort(root);
  return root;
}

/** Το άνοιγμα του κόμβου: το δικό του ή του πλησιέστερου προγόνου με όνομα. */
export function openingOf(n: OpeningNode | null): OpeningInfo | null {
  for (; n; n = n.parent) if (n.opening) return n.opening;
  return null;
}

export interface Arc {
  node: OpeningNode;
  /** γωνίες σε ακτίνια, από 0 ως 2π */
  a0: number;
  a1: number;
  /** 1: ο πρώτος δακτύλιος γύρω από το κέντρο */
  depth: number;
}

/** Οι δακτύλιοι του sunburst γύρω από το `center`, έως `rings`· τα πολύ λεπτά τόξα (και ό,τι έχουν από κάτω) παραλείπονται. */
export function sunburstArcs(center: OpeningNode, rings: number, minAngle = 0.004): Arc[] {
  const out: Arc[] = [];
  const walk = (n: OpeningNode, a0: number, a1: number, depth: number) => {
    const total = n.children.reduce((s, c) => s + c.lines, 0);
    let a = a0;
    for (const c of n.children) {
      const b = a + ((a1 - a0) * c.lines) / total;
      if (b - a >= minAngle) {
        out.push({ node: c, a0: a, a1: b, depth });
        if (depth < rings) walk(c, a, b, depth + 1);
      }
      a = b;
    }
  };
  walk(center, 0, 2 * Math.PI, 1);
  return out;
}

export interface OpeningFamily {
  name: string;
  /** «B20» ή «B20–B99» */
  eco: string;
  /** η πιο σύντομη γραμμή πρώτα (η κύρια) */
  lines: OpeningInfo[];
}

/** Οι οικογένειες ανοιγμάτων (όνομα πριν από το «:»), όσες έχουν τις περισσότερες γραμμές πρώτα. */
export function openingFamilies(entries: readonly OpeningInfo[]): OpeningFamily[] {
  const by = new Map<string, OpeningInfo[]>();
  for (const e of entries) {
    const name = e.name.split(':')[0].trim();
    let list = by.get(name);
    if (!list) by.set(name, (list = []));
    list.push(e);
  }
  return [...by]
    .map(([name, lines]) => {
      lines.sort((a, b) => sanMoves(a.pgn).length - sanMoves(b.pgn).length || a.name.localeCompare(b.name));
      const ecos = lines.map((l) => l.eco).sort();
      const eco = ecos[0] === ecos[ecos.length - 1] ? ecos[0] : `${ecos[0]}–${ecos[ecos.length - 1]}`;
      return { name, eco, lines };
    })
    .sort((a, b) => b.lines.length - a.lines.length || a.name.localeCompare(b.name));
}

/** Τίτλος σελίδας του Wikibooks «Chess Opening Theory» για μια γραμμή: «Chess Opening Theory/1. e4/1...c5». */
export function wikibooksTitle(moves: readonly string[]): string {
  return ['Chess Opening Theory', ...moves.map((m, i) => (i % 2 ? `${(i + 1) / 2}...${m}` : `${i / 2 + 1}. ${m}`))].join('/');
}

export const wikibooksUrl = (title: string): string => `https://en.wikibooks.org/wiki/${title.split('/').map((s) => encodeURIComponent(s.replace(/ /g, '_'))).join('/')}`;

/** Όλες οι γραμμές ενός ανοίγματος σε μία παρτίδα (δέντρο με παραλλαγές)· το όνομα κάθε γραμμής ως σχόλιο εκεί που τελειώνει. */
export function openingGamePgn(name: string, eco: string, lines: readonly OpeningInfo[]): string {
  const g = new Game();
  Object.assign(g.headers, { Event: name, ECO: eco, Opening: name });
  for (const l of lines) {
    let n = g.root;
    const p = Position.fromFen(START_FEN);
    for (const san of sanMoves(l.pgn)) {
      const m = p.parseSan(san);
      if (!m) break;
      n = g.addMove(n, m, p);
      p.makeMove(m);
    }
    if (n !== g.root && !n.comment.split(' · ').includes(l.name)) n.comment = n.comment ? `${n.comment} · ${l.name}` : l.name;
  }
  return writeGame(g);
}

/** Οι ονομασμένες γραμμές που περνούν από τη θέση μετά τις `moves` (και συνεχίζουν ή τελειώνουν εκεί), οι πιο κοντινές πρώτα. */
/** A move of the explorer's named lines: `to` is the position after it, `lines` how many named lines pass through it. */
export interface BookMove {
  uci: string;
  san: string;
  to: string;
  lines: number;
}

/** The explorer's moves per position (hashKey, so transpositions meet), most named lines first. */
export function bookMoves(entries: readonly OpeningInfo[]): Map<string, BookMove[]> {
  const out = new Map<string, BookMove[]>();
  for (const e of entries) {
    const pos = Position.fromFen(START_FEN);
    for (const s of sanMoves(e.pgn)) {
      const mv = pos.parseSan(s);
      if (!mv) break;
      const key = pos.hashKey();
      const uci = pos.moveToUci(mv);
      const san = pos.san(mv);
      pos.makeMove(mv);
      const list = out.get(key) ?? [];
      const b = list.find((x) => x.uci === uci);
      if (b) b.lines++;
      else list.push({ uci, san, to: pos.hashKey(), lines: 1 });
      out.set(key, list);
    }
  }
  for (const list of out.values()) list.sort((a, b) => b.lines - a.lines);
  return out;
}

export function linesFrom(entries: readonly OpeningInfo[], moves: readonly string[]): { info: OpeningInfo; rest: string[] }[] {
  const out: { info: OpeningInfo; rest: string[] }[] = [];
  for (const info of entries) {
    const sans = sanMoves(info.pgn);
    if (sans.length >= moves.length && moves.every((m, i) => sans[i] === m)) out.push({ info, rest: sans.slice(moves.length) });
  }
  return out.sort((a, b) => a.rest.length - b.rest.length || a.info.name.localeCompare(b.info.name));
}
