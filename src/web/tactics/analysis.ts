/** A puzzle formatted as a game for the analysis board: the solution as the main line, and the user's wrong move plus its refutation as a variation. */
import { Position } from '../../core/chess.ts';
import { Game, type GameNode } from '../../core/game.ts';
import { legalUci } from '../../core/puzzle.ts';
import { L } from '../i18n.ts';

export interface AnalysisInput {
  id: string;
  fen: string;
  /** the solution (UCI) */
  moves: string[];
  sourceName?: string;
  gameUrl?: string | null;
  /** moves actually played (e.g. an alternative checkmate to the solution) */
  played?: string[];
  /** wrong move at half-move `ply` and the engine's refutation (UCI) */
  wrong?: { ply: number; uci: string; reply?: string[] } | null;
  /** ply at which the board opens */
  atPly: number;
  /** solver's color (board opens from their side) */
  color?: 'white' | 'black';
}

/** Appends a sequence of UCI moves after a node; stops at the first invalid move. */
function addLine(g: Game, from: GameNode, ucis: readonly string[]): GameNode[] {
  const out: GameNode[] = [];
  const pos = Position.fromFen(from.fen);
  let n = from;
  for (const u of ucis) {
    const m = legalUci(pos, u);
    if (!m) break;
    n = g.addMove(n, m, pos);
    pos.makeMove(m);
    out.push(n);
  }
  return out;
}

/** The game (PGN) with the solution and variations. */
export function puzzleGame(a: AnalysisInput): Game {
  const g = new Game(a.fen);
  g.headers.Event = `${L('Τακτική', 'Puzzle')} #${a.id}${a.sourceName ? ` · ${a.sourceName}` : ''}`;
  const main = [g.root, ...addLine(g, g.root, a.moves)];
  // alternative checkmate to the solution: branch as a variation from where it diverges
  if (a.played) {
    let k = 0;
    while (k < a.played.length && k < a.moves.length && a.played[k] === a.moves[k]) k++;
    if (k < a.played.length && main[k]) addLine(g, main[k], a.played.slice(k));
  }
  if (a.wrong && main[a.wrong.ply]) {
    const v = addLine(g, main[a.wrong.ply], [a.wrong.uci, ...(a.wrong.reply ?? [])]);
    if (v[0]) v[0].nags = [2];
    if (v[0] && a.wrong.reply?.length) v[0].comment = L('Η κίνησή σου· η απάντηση της μηχανής', 'Your move; the engine’s reply');
  }
  return g;
}
