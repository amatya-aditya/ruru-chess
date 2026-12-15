/**
 * Bots with personality and Elo rating: definitions, style-based move selection, reference-database book,
 * draw acceptance and result handling, with intermediate levels, node limits, and "blunders" for weak bots.
 */
import { deadLine } from '../../core/pressure.ts';

export type BotStyle = 'beginner' | 'balanced' | 'aggressive' | 'solid';

export interface BotSpec {
  id: string;
  /** UCI engine (Stockfish, etc.), Leela (Lc0 with a network that plays for a win), or Maia (Lc0, one node per move) */
  kind?: 'engine' | 'leela' | 'maia';
  /** for Maia: the Elo of the weights */
  maiaElo?: number;
  /** name [Greek, English] */
  name: [string, string];
  /** one-sentence character description */
  blurb: [string, string];
  /** approximate playing strength (for display) */
  elo: number;
  style: BotStyle;
  /** engine strength: UCI_Elo (from 1320 in Stockfish) or Skill Level 0-20; omitted = full strength */
  strength: { elo?: number; skill?: number };
  /** thinking time per move without a clock (ms) */
  movetime: number;
  /** search node limit (weak bots see only slightly ahead); 0 = time-based */
  nodes: number;
  /** how many lines to request from the engine to choose from by style */
  multipv: number;
  /** how much worse (in centipawns) the chosen move may be compared to the best move */
  window: number;
  /** probability of an entirely random move (beginner blunder) */
  blunder: number;
  /** "book" plies (moves from the reference database tree); 0 = none */
  book: number;
  /** what it says at the start and end [Greek, English] */
  says: { hi: [string, string]; won: [string, string]; lost: [string, string]; draw: [string, string] };
}

/** The ladder of opponents, from beginner up to full engine (Stockfish or whichever engine is default). */
export const ENGINE_BOTS: BotSpec[] = [
  {
    id: 'beginner',
    name: ['Mark ο αρχάριος', 'Mark the beginner'],
    blurb: ['Μόλις έμαθε τις κινήσεις. Αφήνει κομμάτια και χάνει ευκαιρίες.', 'Has just learned the moves. Hangs pieces and misses chances.'],
    elo: 800,
    style: 'beginner',
    strength: { skill: 0 },
    movetime: 80,
    nodes: 600,
    multipv: 5,
    window: 450,
    blunder: 0.14,
    book: 0,
    says: {
      hi: ['Γεια! Ελπίζω να μη με κερδίσεις πολύ γρήγορα…', 'Hi! I hope you won’t beat me too quickly…'],
      won: ['Κέρδισα; Δεν το πιστεύω!', 'I won? I can’t believe it!'],
      lost: ['Μπράβο! Θα ξαναπροσπαθήσω.', 'Well done! I’ll try again.'],
      draw: ['Ισοπαλία! Δεν είναι κι άσχημα.', 'A draw! Not bad at all.'],
    },
  },
  {
    id: 'kid',
    name: ['Lily η μικρή', 'Lily the youngster'],
    blurb: ['Παίζει στο σχολικό πρωτάθλημα. Βλέπει απειλές ενός βήματος, όχι δύο.', 'Plays in the school championship. Sees one-move threats, not two.'],
    elo: 1000,
    style: 'beginner',
    strength: { skill: 1 },
    movetime: 120,
    nodes: 2500,
    multipv: 4,
    window: 230,
    blunder: 0.06,
    book: 2,
    says: {
      hi: ['Γεια σου! Η δασκάλα μου λέει να βγάζω πρώτα τα κομμάτια.', 'Hello! My teacher says to develop my pieces first.'],
      won: ['Ναι! Θα το πω στην τάξη μου!', 'Yes! I’m telling my whole class!'],
      lost: ['Ωχ… Μου δείχνεις μετά τι έκανα λάθος;', 'Oh… Will you show me what I did wrong?'],
      draw: ['Ισοπαλία! Καλή παρτίδα.', 'A draw! Good game.'],
    },
  },
  {
    id: 'cafe',
    name: ['Jack του καφενείου', 'Jack from the café'],
    blurb: ['Παίζει γρήγορα και του αρέσουν οι αλλαγές και τα σαχ. Συχνά ξεχνά ένα κομμάτι.', 'Plays fast and loves trades and checks. Often forgets a piece.'],
    elo: 1200,
    style: 'aggressive',
    strength: { skill: 3 },
    movetime: 200,
    nodes: 7000,
    multipv: 4,
    window: 130,
    blunder: 0.03,
    book: 4,
    says: {
      hi: ['Έλα, μια γρήγορη πριν κρυώσει ο καφές!', 'Come on, a quick one before the coffee gets cold!'],
      won: ['Χα! Άλλη μία για τη συλλογή μου.', 'Ha! Another one for my collection.'],
      lost: ['Καλά, καλά… Ρεβάνς;', 'Alright, alright… Rematch?'],
      draw: ['Ισοπαλία. Κερνάω εγώ τον επόμενο.', 'A draw. Next coffee’s on me.'],
    },
  },
  {
    id: 'student',
    name: ['Leo ο μαθητής', 'Leo the student'],
    blurb: ['Ξέρει τα βασικά ανοίγματα· στο μέσο της παρτίδας κάνει λάθη.', 'Knows the main openings; makes mistakes in the middlegame.'],
    elo: 1350,
    style: 'balanced',
    strength: { elo: 1350 },
    movetime: 300,
    nodes: 18_000,
    multipv: 3,
    window: 80,
    blunder: 0.015,
    book: 8,
    says: {
      hi: ['Γεια! Διάβασα χθες για το ισπανικό άνοιγμα.', 'Hi! I read about the Spanish opening yesterday.'],
      won: ['Τελικά το διάβασμα βοηθά!', 'So studying does pay off!'],
      lost: ['Πρέπει να δω ξανά το μέσο της παρτίδας.', 'I need to work on my middlegame.'],
      draw: ['Δίκαιο αποτέλεσμα.', 'A fair result.'],
    },
  },
  {
    id: 'club',
    name: ['Emma του ομίλου', 'Emma from the club'],
    blurb: ['Τακτική παίκτρια ομίλου. Ξέρει το ρεπερτόριό της· στο φινάλε δυσκολεύεται.', 'A regular club player. Knows her repertoire; struggles in endgames.'],
    elo: 1550,
    style: 'balanced',
    strength: { elo: 1550 },
    movetime: 400,
    nodes: 45_000,
    multipv: 3,
    window: 55,
    blunder: 0.008,
    book: 10,
    says: {
      hi: ['Καλή παρτίδα! Παίζουμε σοβαρά όμως.', 'Have a good game! We play seriously, though.'],
      won: ['Ωραία μάχη. Ευχαριστώ για την παρτίδα!', 'A nice fight. Thanks for the game!'],
      lost: ['Έπαιξες καλά. Μπράβο σου.', 'You played well. Well done.'],
      draw: ['Ισοπαλία· σφιχτή παρτίδα.', 'A draw; a tight game.'],
    },
  },
  {
    id: 'attacker',
    name: ['Max ο επιθετικός', 'Max the attacker'],
    blurb: ['Ψάχνει σαχ και αιχμαλωσίες· ρισκάρει για να επιτεθεί στον βασιλιά.', 'Looks for checks and captures; takes risks to attack the king.'],
    elo: 1700,
    style: 'aggressive',
    strength: { elo: 1700 },
    movetime: 500,
    nodes: 90_000,
    multipv: 4,
    window: 70,
    blunder: 0,
    book: 10,
    says: {
      hi: ['Ο βασιλιάς σου ας προσέχει!', 'Your king had better watch out!'],
      won: ['Επίθεση! Αυτό είναι σκάκι!', 'Attack! That’s what chess is about!'],
      lost: ['Η επίθεση δεν πέρασε αυτή τη φορά…', 'The attack didn’t get through this time…'],
      draw: ['Ισοπαλία; Ήθελα ματ!', 'A draw? I wanted mate!'],
    },
  },
  {
    id: 'solid',
    name: ['Sophie η σταθερή', 'Sophie the solid'],
    blurb: ['Παίζει ασφαλή θεωρία, ανταλλάσσει όταν προηγείται και σπάνια ρισκάρει.', 'Plays safe theory, trades when ahead and rarely takes risks.'],
    elo: 2000,
    style: 'solid',
    strength: { elo: 2000 },
    movetime: 700,
    nodes: 0,
    multipv: 3,
    window: 35,
    blunder: 0,
    book: 12,
    says: {
      hi: ['Ας δούμε ποιος θα κάνει το πρώτο λάθος.', 'Let’s see who makes the first mistake.'],
      won: ['Υπομονή και καθαρό παιχνίδι.', 'Patience and clean play.'],
      lost: ['Δεν σου άφησα πολλά· μπράβο που τα βρήκες.', 'I didn’t give you much; well done for finding it.'],
      draw: ['Ισοπαλία, όπως συνήθως με σωστό παιχνίδι.', 'A draw, as usual with correct play.'],
    },
  },
  {
    id: 'expert',
    name: ['Daniel ο υποψήφιος μάστερ', 'Daniel the candidate master'],
    blurb: ['Ακριβής και υπομονετικός. Περιμένει το πρώτο σου λάθος και δεν το συγχωρεί.', 'Precise and patient. Waits for your first mistake and does not forgive it.'],
    elo: 2250,
    style: 'balanced',
    strength: { elo: 2250 },
    movetime: 900,
    nodes: 0,
    multipv: 2,
    window: 25,
    blunder: 0,
    book: 14,
    says: {
      hi: ['Καλή επιτυχία. Θα τη χρειαστείς.', 'Good luck. You’ll need it.'],
      won: ['Ένα λάθος ήταν αρκετό.', 'One mistake was enough.'],
      lost: ['Εντυπωσιακό. Σε υποτίμησα.', 'Impressive. I underestimated you.'],
      draw: ['Σωστή παρτίδα και από τους δύο.', 'Correct play from both of us.'],
    },
  },
  {
    id: 'master',
    name: ['Elena η μάστερ', 'Elena the master'],
    blurb: ['Δυνατή και ακριβής· τιμωρεί τα λάθη και ξέρει πολλή θεωρία.', 'Strong and precise; punishes mistakes and knows a lot of theory.'],
    elo: 2500,
    style: 'balanced',
    strength: { elo: 2500 },
    movetime: 1200,
    nodes: 0,
    multipv: 2,
    window: 15,
    blunder: 0,
    book: 16,
    says: {
      hi: ['Σε ακούω. Η πρώτη κίνηση είναι δική σου.', 'I’m listening. The first move is yours.'],
      won: ['Καλή προσπάθεια. Δες ξανά την παρτίδα με τη μηχανή.', 'A good try. Go through the game with the engine.'],
      lost: ['Συγχαρητήρια! Αυτή η νίκη αξίζει πολλά.', 'Congratulations! That win is worth a lot.'],
      draw: ['Ισοπαλία με μάστερ: ωραίο αποτέλεσμα.', 'A draw against a master: a fine result.'],
    },
  },
  {
    id: 'full',
    name: ['Η μηχανή στο φουλ', 'Full-strength engine'],
    blurb: ['Χωρίς όριο δύναμης: για εξάσκηση σε θέσεις που πρέπει να κρατήσεις.', 'No strength limit: for practising positions you must hold.'],
    elo: 3500,
    style: 'balanced',
    strength: {},
    movetime: 1500,
    nodes: 0,
    multipv: 1,
    window: 0,
    blunder: 0,
    book: 0,
    says: {
      hi: ['Έτοιμη.', 'Ready.'],
      won: ['1-0. Ή 0-1. Πάντως όχι υπέρ σου.', 'Game over. Not in your favour.'],
      lost: ['Αδύνατον… Έλεγξε μήπως έπαιζε άλλη μηχανή!', 'Impossible… Check whether another engine was playing!'],
      draw: ['Ισοπαλία. Πολύ καλή άμυνα.', 'A draw. Very good defence.'],
    },
  },
];

/** Leela (Lc0 with its network): a neural network that avoids settling for a draw. */
export const LEELA_BOT: BotSpec = {
  id: 'leela',
  kind: 'leela',
  name: ['Leela', 'Leela'],
  blurb: ['Νευρωνικό δίκτυο (Lc0): παίζει με σχέδιο και ψάχνει νίκη ακόμη και σε ισόπαλες θέσεις.', 'A neural network (Lc0): plays with a plan and looks for a win even in drawn positions.'],
  elo: 2600,
  style: 'balanced',
  strength: {},
  movetime: 2500,
  nodes: 0,
  multipv: 1,
  window: 0,
  blunder: 0,
  book: 0,
  says: {
    hi: ['Ας δούμε τι έχει η θέση.', 'Let’s see what the position holds.'],
    won: ['Η πίεση απέδωσε.', 'The pressure paid off.'],
    lost: ['Καλή άμυνα και καλή επίθεση. Μπράβο.', 'Good defence and good attack. Well done.'],
    draw: ['Δεν βρήκα δρόμο. Καλά κράτησες.', 'I found no way through. Well held.'],
  },
};

/** Maia bot for a given rating (plays like a human at that Elo: same ideas, same mistakes). */
export function maiaBot(elo: number): BotSpec {
  return {
    id: `maia-${elo}`,
    kind: 'maia',
    maiaElo: elo,
    name: [`Maia ${elo}`, `Maia ${elo}`],
    blurb: [`Παίζει σαν άνθρωπος με ${elo}: τις ίδιες ιδέες και τα ίδια λάθη.`, `Plays like a ${elo}-rated human: the same ideas and the same mistakes.`],
    elo,
    style: 'balanced',
    strength: {},
    movetime: 0,
    nodes: 0,
    multipv: 1,
    window: 0,
    blunder: 0,
    book: 0,
    says: {
      hi: ['Καλή παρτίδα!', 'Have a good game!'],
      won: ['Ωραία παρτίδα, ευχαριστώ!', 'Nice game, thanks!'],
      lost: ['Μπράβο, έπαιξες καλύτερα.', 'Well played, you were better.'],
      draw: ['Ισοπαλία, καλή παρτίδα.', 'A draw, good game.'],
    },
  };
}

/** Random number generator 0..1 (deterministic in tests). */
export type Rng = () => number;

export interface BotLine {
  /** evaluation from White's perspective */
  cp: number | null;
  mate: number | null;
  uci: string[];
  san: string[];
}

/** Line evaluation from the side to move's perspective, in centipawns (checkmate: ±10000). */
export function lineScore(l: { cp: number | null; mate: number | null }, whiteToMove: boolean): number {
  const sign = whiteToMove ? 1 : -1;
  if (l.mate !== null && l.mate !== undefined && l.mate !== 0) return sign * (l.mate > 0 ? 10000 - l.mate : -10000 - l.mate);
  return sign * (l.cp ?? 0);
}

/** Style bonus for the first move of a line (in centipawns). */
function styleBonus(style: BotStyle, san: string, uci: string, ahead: boolean, whiteToMove: boolean): number {
  const check = /[+#]/.test(san);
  const capture = san.includes('x');
  const toRank = Number(uci[3]);
  const forward = whiteToMove ? toRank >= 5 : toRank <= 4;
  switch (style) {
    case 'aggressive':
      return (check ? 35 : 0) + (capture ? 20 : 0) + (forward ? 10 : 0);
    case 'solid':
      // trades when ahead, castling, no pointless check chasing
      return (capture && ahead ? 25 : 0) + (san.startsWith('O-O') ? 20 : 0) - (check && !ahead ? 10 : 0);
    default:
      return 0;
  }
}

/**
 * Bot move selection from engine lines: only moves within `window` centipawns of the best;
 * "beginner" picks nearly randomly, "balanced" uses weights favoring stronger moves,
 * "aggressive" and "solid" apply style bonuses. No lines: null (falls back to bestmove).
 */
export function chooseBotMove(lines: BotLine[], spec: Pick<BotSpec, 'style' | 'window'>, whiteToMove: boolean, rng: Rng = Math.random): string | null {
  const cands = lines.filter((l) => l.uci.length > 0);
  if (!cands.length) return null;
  const scored = cands.map((l) => ({ l, s: lineScore(l, whiteToMove) }));
  const best = Math.max(...scored.map((x) => x.s));
  // checkmate for us: always play the best move (no bot misses a mate it sees)
  if (best >= 9000) return scored.find((x) => x.s === best)!.l.uci[0];
  const pool = scored.filter((x) => best - x.s <= spec.window && x.s > -9000);
  const list = pool.length ? pool : [scored.find((x) => x.s === best)!];
  if (list.length === 1) return list[0].l.uci[0];
  const ahead = best > 150;
  if (spec.style === 'aggressive' || spec.style === 'solid') {
    let pick = list[0];
    let top = -Infinity;
    for (const x of list) {
      const v = x.s + styleBonus(spec.style, x.l.san[0] ?? '', x.l.uci[0], ahead, whiteToMove) + rng() * 8;
      if (v > top) {
        top = v;
        pick = x;
      }
    }
    return pick.l.uci[0];
  }
  // weights: beginner nearly uniform, balanced exponentially favoring stronger moves
  const k = spec.style === 'beginner' ? 400 : Math.max(10, spec.window / 2);
  const weights = list.map((x) => Math.exp(-(best - x.s) / k));
  return list[weighted(weights, rng)].l.uci[0];
}

/**
 * Avoid pointless simplification: while the bot is not worse, drop lines that immediately lead to a dead
 * draw (e.g. rook for knight at 0.00), provided another line remains within 0.6 pawns. Otherwise keep lines as-is.
 */
export function keepAlive<T extends BotLine>(fen: string, lines: T[], whiteToMove: boolean): T[] {
  const cands = lines.filter((l) => l.uci.length > 0);
  if (cands.length < 2) return lines;
  const best = Math.max(...cands.map((l) => lineScore(l, whiteToMove)));
  if (best < -30 || best >= 9000) return lines;
  const dead = cands.map((l) => deadLine(fen, l.uci));
  if (!dead.some(Boolean)) return lines;
  const alive = cands.filter((l, i) => !dead[i]);
  return alive.some((l) => best - lineScore(l, whiteToMove) <= 60) ? alive : lines;
}

/** A candidate bot move: evaluation from its own perspective and how many times the resulting position has already occurred. */
export interface RepCandidate {
  uci: string;
  score: number;
  seen: number;
  /** its line immediately ends in a dead draw (avoided while another comparable move exists) */
  dead?: boolean;
}

/**
 * Repetition avoidance: when the bot is not worse (>= -0.2), among moves within `tol` centipawns of the
 * best it picks one leading to an unseen position, weighted toward stronger moves (so in equal
 * positions it tries other ideas instead of always repeating the first); if none exists, the one with fewest
 * repetitions. When worse or seeing mate: null (keeps its own choice).
 */
export function avoidRepetition(cands: RepCandidate[], tol: number, rng: Rng = Math.random): string | null {
  if (!cands.length) return null;
  const best = Math.max(...cands.map((c) => c.score));
  if (best < -20 || best >= 9000) return null;
  const near = cands.filter((c) => best - c.score <= tol);
  // avoid dead draw when another comparable move exists
  const pool = near.some((c) => !c.dead) ? near.filter((c) => !c.dead) : near;
  const fewest = Math.min(...pool.map((c) => c.seen));
  const list = pool.filter((c) => c.seen === fewest);
  const k = Math.max(4, tol / 2);
  return list[weighted(list.map((c) => Math.exp(-(best - c.score) / k)), rng)].uci;
}

/** Index chosen with probability proportional to weight. */
export function weighted(weights: number[], rng: Rng = Math.random): number {
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (!(sum > 0)) return 0;
  let r = rng() * sum;
  for (let i = 0; i < weights.length; i++) {
    r -= Math.max(0, weights[i]);
    if (r < 0) return i;
  }
  return weights.length - 1;
}

/**
 * Maia move from network probabilities: like a human, usually the most likely move, but not always.
 * Probabilities are sharpened (temperature 0.5) and moves below 3% are ignored.
 */
export function sampleHuman(moves: Array<{ uci: string; p: number }>, rng: Rng = Math.random, temperature = 0.5): string | null {
  if (!moves.length) return null;
  const top = Math.max(...moves.map((m) => m.p));
  const pool = moves.filter((m) => m.p >= 0.03 || m.p === top);
  return pool[weighted(pool.map((m) => Math.pow(m.p, 1 / temperature)), rng)].uci;
}

export interface BookCandidate {
  uci: string;
  games: number;
  /** score of the side to move 0..1 */
  score: number;
}

/**
 * "Book" move from a database tree: only moves with enough games (>= 3 and >= 3% of the
 * position's games) and an acceptable score (>= 35%). Aggressive prefers high scores, solid prefers
 * popular moves. None suitable: null (engine plays).
 */
export function pickBookMove(moves: BookCandidate[], style: BotStyle, rng: Rng = Math.random): string | null {
  const total = moves.reduce((a, m) => a + m.games, 0);
  if (total < 10) return null;
  const ok = moves.filter((m) => m.uci && m.games >= 3 && m.games >= total * 0.03 && m.score >= 0.35);
  if (!ok.length) return null;
  const weights = ok.map((m) => {
    const pop = m.games / total;
    if (style === 'aggressive') return pop * Math.pow(m.score + 0.2, 4);
    if (style === 'solid') return Math.pow(pop, 1.6);
    return pop;
  });
  return ok[weighted(weights, rng)].uci;
}

/**
 * Does the bot accept a draw? Yes when not better (evaluation from its perspective <= 0.3,
 * or <= 0.1 in the first 30 plies); full engine only when worse or the position is dead.
 */
export function acceptsDraw(botScore: number | null, plies: number, full = false): boolean {
  if (botScore === null) return false;
  if (full) return botScore <= 0 || Math.abs(botScore) < 15;
  return botScore <= (plies < 30 ? 10 : 30);
}

export type GameOutcome = 'win' | 'loss' | 'draw';

/** Game result for the user from PGN "1-0" / "0-1" / "1/2-1/2". */
export function outcomeFor(result: string, color: 'white' | 'black'): GameOutcome | null {
  if (result === '1/2-1/2') return 'draw';
  if (result === '1-0') return color === 'white' ? 'win' : 'loss';
  if (result === '0-1') return color === 'black' ? 'win' : 'loss';
  return null;
}

/** Was the position target achieved? "Win": win only. "Hold the draw": draw or win. */
export function practiceSuccess(target: 'win' | 'draw', outcome: GameOutcome): boolean {
  return target === 'win' ? outcome === 'win' : outcome !== 'loss';
}

/** User's results against a bot. */
export interface BotRecord {
  w: number;
  d: number;
  l: number;
}

/** Updated results summary after a game. */
export function addOutcome(r: BotRecord | undefined, o: GameOutcome): BotRecord {
  const x = { w: r?.w ?? 0, d: r?.d ?? 0, l: r?.l ?? 0 };
  if (o === 'win') x.w++;
  else if (o === 'draw') x.d++;
  else x.l++;
  return x;
}

/** Position key for threefold repetition: piece placement, turn, castling, en passant (without move counters). */
export function repetitionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

/** How many times the last position in the sequence occurred (FENs from start to end). */
export function repetitions(fens: string[]): number {
  if (!fens.length) return 0;
  const last = repetitionKey(fens[fens.length - 1]);
  return fens.filter((f) => repetitionKey(f) === last).length;
}

// ---------------------------------------------------------------------------
// human pacing: how long each opponent "thinks" before playing

export interface ThinkStyle {
  /** average time per move (ms) */
  avg: number;
  /** bounds (ms) */
  min: number;
  max: number;
  /** how much extra time to think in difficult positions (0 = none, 1 = normal, 2 = a lot) */
  depth: number;
}

/** Pacing per character: coffee-house Jack plays fast, while Sophie and Daniel take their time. */
const THINK: Record<string, ThinkStyle> = {
  beginner: { avg: 1400, min: 500, max: 4000, depth: 0.6 },
  kid: { avg: 1200, min: 400, max: 3500, depth: 0.5 },
  cafe: { avg: 700, min: 300, max: 2000, depth: 0.3 },
  student: { avg: 2200, min: 600, max: 7000, depth: 1.1 },
  club: { avg: 2600, min: 700, max: 8000, depth: 1.2 },
  attacker: { avg: 1600, min: 500, max: 6000, depth: 1 },
  solid: { avg: 3200, min: 900, max: 10000, depth: 1.4 },
  expert: { avg: 3600, min: 800, max: 12000, depth: 1.6 },
  master: { avg: 3000, min: 600, max: 12000, depth: 1.8 },
  full: { avg: 1000, min: 400, max: 2500, depth: 0.4 },
  leela: { avg: 2800, min: 2000, max: 5000, depth: 0.5 },
  maia: { avg: 1800, min: 500, max: 6000, depth: 1 },
};

export function thinkStyle(bot: BotSpec): ThinkStyle {
  const s = THINK[bot.kind === 'maia' ? 'maia' : bot.id];
  if (s) return s;
  // custom settings: stronger, more thoughtful
  const avg = Math.round(Math.min(3500, Math.max(1000, bot.elo * 1.3)));
  return { avg, min: 400, max: avg * 3, depth: 1 };
}

export interface ThinkContext {
  /** number of legal moves */
  legal: number;
  /** plies played in the game so far */
  ply: number;
  /** book move (theory) */
  book?: boolean;
  /** side to move is in check */
  inCheck?: boolean;
  /** recaptures the piece that was just captured */
  recapture?: boolean;
  /** engine line evaluations from its perspective (centipawns), best first */
  scores?: number[];
  /** evaluation of its previous move (for detecting sharp swings) */
  prevScore?: number | null;
  /** with clock: remaining time and increment (ms) */
  clock?: { left: number; inc: number };
}

/**
 * Thinking time (ms) in this position: fast in theory, forced moves, and recaptures;
 * longer when there are many comparable options, when only one move holds the position, or when something
 * shifted sharply. With a clock, never long enough to risk flagging.
 */
export function thinkMs(style: ThinkStyle, c: ThinkContext, rng: () => number = Math.random): number {
  // most thinks cluster near the mean, with occasional much faster or slower moves
  const noise = Math.exp((rng() + rng() + rng() - 1.5) * 0.7);
  let t: number;
  if (c.legal <= 1) t = style.min * 0.6 + rng() * 300;
  else if (c.book) t = style.avg * (0.25 + rng() * 0.35);
  else {
    let k = c.ply < 12 ? 0.6 : c.ply < 50 ? 1.1 : 1;
    const best = c.scores?.[0];
    if (best !== undefined && c.scores!.length > 1) {
      if (c.scores!.filter((s) => best - s <= 35).length >= 3) k *= 1 + 0.35 * style.depth;
      if (best - c.scores![1] >= 150 && Math.abs(best) < 600) k *= 1 + 0.5 * style.depth;
    }
    if (best !== undefined && c.prevScore != null && Math.abs(best - c.prevScore) >= 120) k *= 1 + 0.6 * style.depth;
    // clear position (winning or losing): play faster
    if (best !== undefined && Math.abs(best) >= 700) k *= 0.7;
    if (c.inCheck) k *= 0.8;
    if (c.recapture) k *= 0.45;
    t = style.avg * k * noise;
  }
  t = Math.max(c.legal <= 1 ? style.min * 0.5 : style.min, Math.min(style.max, t));
  if (c.clock) t = Math.min(t, c.clock.left / 25 + c.clock.inc * 0.8, c.clock.left * 0.2);
  return Math.max(150, Math.round(t));
}
