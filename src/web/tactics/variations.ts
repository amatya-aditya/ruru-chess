/**
 * Sub-variations of a source solution (e.g. "1. Nxc4 Qxc4 (1... b5 2. d6 Nxd6 ...) 2. Bb3 ..."): the opponent's
 * defenses to refute, in the order they are written. Solver alternatives are not played
 * (they are shown in the source solution).
 */
import { Position } from '../../core/chess.ts';
import type { GameNode } from '../../core/game.ts';
import { parseGames } from '../../core/pgn.ts';
import { standardUci } from '../../core/puzzle.ts';
import { moveText } from './logic.ts';

export interface SubLine {
  /** the position before the opponent's defense */
  fen: string;
  /** the line in UCI: first the defense, then the solver's reply, etc. */
  moves: string[];
  /** the defense, e.g. "1...b5" */
  label: string;
  /** the source comment after each move in the line ('' for no comment) */
  notes: string[];
}

function tree(fen: string, solution: string): GameNode | null {
  try {
    return parseGames(`[Event "?"]\n[SetUp "1"]\n[FEN "${fen}"]\n\n${solution}\n`)[0]?.game.root ?? null;
  } catch {
    return null;
  }
}

/** The line from a node downward (always the first continuation), with its comments. */
function line(n: GameNode | undefined): { moves: string[]; notes: string[] } {
  const moves: string[] = [];
  const notes: string[] = [];
  for (let x = n; x; x = x.children[0]) {
    moves.push(standardUci(x.move));
    notes.push(x.comment.trim());
  }
  return { moves, notes };
}

/** Comments for the solution's main line, one per ply (for lessons). */
export function lineNotes(fen: string, solution: string): string[] {
  if (!solution.includes('{')) return [];
  const root = tree(fen, solution);
  return root ? line(root.children[0]).notes : [];
}

export function subLines(fen: string, solution: string, solver: 'white' | 'black'): SubLine[] {
  if (!solution.includes('(')) return [];
  const root = tree(fen, solution);
  if (!root) return [];
  const out: SubLine[] = [];
  const walk = (node: GameNode) => {
    const turn = Position.fromFen(node.fen).turn === 0 ? 'white' : 'black';
    node.children.forEach((child, i) => {
      if (i === 0 || turn === solver) return;
      out.push({ fen: node.fen, ...line(child), label: moveText(node.fen, child.san) });
      walk(child);
    });
    if (node.children[0]) walk(node.children[0]);
  };
  walk(root);
  // the defense and at least one solver reply
  return out.filter((x) => x.moves.length >= 2);
}
