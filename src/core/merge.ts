/**
 * Merge games (e.g. book chapters split across multiple games): the 1st provides the main line and
 * subsequent games are inserted into its tree as variations where they diverge, along with all their own
 * variations (recursively). Matching move at the same node: kept once with comments, NAGs, and graphics from
 * both. Only games with the same starting position can be merged.
 */
import { Game, GameNode } from './game.ts';
import { nagGroup } from './nag.ts';

/** maximum number of games in a single merge */
export const MAX_MERGE = 50;

/** position without move counters (same position even with a different move number) */
const placement = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/** Comment from both games: included once if identical (or already present), otherwise both. */
const joinText = (a: string, b: string) => (!b || a.includes(b) ? a : a ? `${a} ${b}` : b);

/** Copies comments, NAGs, and graphics from `src` to `dst`; for symbols in the same group (e.g. ! and ?), the first game's symbol is kept. */
function mergeNotes(dst: GameNode, src: GameNode): void {
  dst.comment = joinText(dst.comment, src.comment);
  dst.preComment = joinText(dst.preComment, src.preComment);
  for (const n of src.nags) if (!dst.nags.some((m) => m === n || nagGroup(m) === nagGroup(n))) dst.nags.push(n);
  for (const s of src.shapes) if (!dst.shapes.some((t) => t.from === s.from && t.to === s.to)) dst.shapes.push({ ...s });
  dst.clock ||= src.clock;
  dst.emt ||= src.emt;
  dst.evalText ||= src.evalText;
}

/** Moves after `src` into `dst`: matching moves merge recursively, new moves are added as variations. */
function mergeInto(dst: GameNode, src: GameNode): void {
  mergeNotes(dst, src);
  for (const c of src.children) {
    const same = dst.children.find((d) => d.move === c.move);
    if (same) mergeInto(same, c);
    else {
      const n = new GameNode();
      n.parent = dst;
      n.move = c.move;
      n.san = c.san;
      n.fen = c.fen;
      n.ply = c.ply;
      dst.children.push(n);
      mergeInto(n, c);
    }
  }
}

/**
 * Builds a new game from `games` in order (originals stay untouched). Tags come from the first game; `event`, if
 * given, replaces Event. Throws if any game starts from a different position.
 */
export function mergeGames(games: Game[], event?: string): Game {
  if (games.length < 2) throw new Error('Χρειάζονται τουλάχιστον 2 παρτίδες για συγχώνευση.');
  const out = games[0].clone();
  const start = placement(out.startFen);
  games.slice(1).forEach((g, i) => {
    if (placement(g.startFen) !== start)
      throw new Error(`Η παρτίδα ${i + 2} ξεκινά από άλλη αρχική θέση (FEN): συγχωνεύονται μόνο παρτίδες από την ίδια θέση.`);
  });
  for (const g of games.slice(1)) mergeInto(out.root, g.root);
  if (event?.trim()) out.headers.Event = event.trim();
  return out;
}
