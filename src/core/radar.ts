/**
 * «Ραντάρ»: από την πλήρη ανάλυση (reviewGame) των παρτίδων ενός παίκτη, προφίλ 8 δεξιοτήτων 0..99. Κάθε άξονας είναι η
 * ακρίβεια των κινήσεων όπου «παιζόταν» αυτή η δεξιότητα, με βάρος την πολυπλοκότητα της θέσης (διακύμανση της
 * αξιολόγησης) και τη δύναμη του αντιπάλου, τραβηγμένη προς το συνολικό επίπεδο όταν τα δείγματα είναι λίγα (για να μη
 * δίνουν 3 θέσεις ακραίο σκορ), και βαθμονομημένη σε 0..99. Μαζί και εκτίμηση Elo από το (κομμένο) ACPL.
 * Από το Intermezzo· τα τακτικά εδώ: κρίσιμη θέση με καλύτερη κίνηση αναγκαστική (x + # =), χωρίς ανίχνευση μοτίβων.
 */
import { winningChances, type GameEval, type MoveClass, type MoveReview } from './review.ts';

export const SKILLS = ['openings', 'tactics', 'calculation', 'positional', 'defense', 'endgame', 'time', 'resilience'] as const;
export type Skill = (typeof SKILLS)[number];

const T = {
  /** διαφορά % νίκης καλύτερης / 2ης κίνησης: κρίσιμη θέση */
  sharpGap: 12,
  /** % νίκης του παίκτη κάτω από αυτό: άμυνα / σχεδόν χαμένη */
  worse: 45,
  losing: 30,
  lowTime: 60,
  saved: 30,
  collapse: 70,
  window: 3,
  wMin: 0.4,
  wMax: 12,
  cplCap: 500,
  /** ψευδο-κινήσεις προς το συνολικό επίπεδο */
  prior: 6,
  high: 40,
  medium: 15,
};

export interface RadarGame {
  gameId: number;
  title: string;
  color: 'white' | 'black';
  result: 'win' | 'loss' | 'draw';
  opponentElo: number | null;
  /** review.moves */
  moves: MoveReview[];
  evals: Array<GameEval | null>;
  /** δευτερόλεπτα στο ρολόι μετά την ημικίνηση i (index = ply)· null: άγνωστο */
  clocks: Array<number | null>;
}

export interface RadarSpot {
  gameId: number;
  title: string;
  ply: number;
  label: string;
  best: string | null;
  cls: MoveClass | null;
  accuracy: number;
}

export interface RadarAxis {
  score: number | null;
  elo: number | null;
  sample: number;
  confidence: 'high' | 'medium' | 'low';
  solid: number;
  slips: number;
  /** τα 5 ακριβότερα λάθη, το χειρότερο πρώτο */
  costliest: RadarSpot[];
}

export interface RadarResult {
  axes: Record<Skill, RadarAxis>;
  accuracy: number | null;
  elo: number | null;
  games: number;
  moves: number;
}

interface Scored {
  g: RadarGame;
  m: MoveReview;
  acc: number;
  cpl: number;
  /** % νίκης του παίκτη πριν από την κίνηση */
  winBefore: number;
  sharp: number;
  forcing: boolean;
  weight: number;
  clock: number | null;
}

/** ELO ≈ 3100·e^(−0.01·ACPL), σε ανθρώπινο εύρος. */
export const acplToElo = (acpl: number): number => Math.min(2900, Math.max(400, 3100 * Math.exp(-0.01 * acpl)));
const calibrate = (acc: number): number => Math.min(99, Math.max(0, 1.5 * acc - 51));
const SOLID = new Set<MoveClass>(['brilliant', 'great', 'best', 'good']);
const COSTLY = new Set<MoveClass>(['mistake', 'blunder', 'missed']);

function volatility(seq: number[], ply: number): number {
  const xs = seq.slice(Math.max(0, ply - T.window), ply + T.window + 1);
  if (!xs.length) return 1;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const std = Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / xs.length);
  return Math.min(T.wMax, Math.max(T.wMin, std));
}

function scoreGame(g: RadarGame): Scored[] {
  // % νίκης των λευκών ανά ημικίνηση (για τη διακύμανση)· κενά: η προηγούμενη τιμή
  const seq: number[] = [];
  for (let i = 0; i < g.evals.length; i++) {
    const e = g.evals[i];
    seq.push(e ? 50 + 50 * winningChances(e.cp, e.mate) : (seq[i - 1] ?? 50));
  }
  const opp = g.opponentElo && g.opponentElo > 0 ? Math.min(2, Math.max(0.5, g.opponentElo / 1500)) : 1;
  const white = g.color === 'white';
  const pv = white ? 1 : -1;
  return g.moves
    .filter((m) => m.white === white && m.accuracy !== null && m.cls !== null && m.cls !== 'book')
    .map((m) => {
      const wcB = winningChances(m.before.cp, m.before.mate);
      const sec = g.evals[m.ply - 1]?.second;
      const best = m.best?.san[0] ?? m.san;
      return {
        g,
        m,
        acc: m.accuracy!,
        cpl: Math.min(m.cpLoss, T.cplCap),
        winBefore: 50 + 50 * pv * wcB,
        sharp: sec ? Math.max(0, 50 * pv * (wcB - winningChances(sec.cp, sec.mate))) : 0,
        forcing: /[x+#=]/.test(best),
        weight: volatility(seq, m.ply) * opp,
        clock: g.clocks[m.ply] ?? null,
      };
    });
}

const wAcc = (xs: Scored[]): number => {
  const w = xs.reduce((a, s) => a + s.weight, 0);
  return w > 0 ? xs.reduce((a, s) => a + s.acc * s.weight, 0) / w : xs.reduce((a, s) => a + s.acc, 0) / Math.max(1, xs.length);
};
const meanCpl = (xs: Scored[]): number => (xs.length ? xs.reduce((a, s) => a + s.cpl, 0) / xs.length : 0);

function axis(xs: Scored[], overall: { acc: number; acpl: number }): RadarAxis {
  const n = xs.length;
  const solid = xs.filter((s) => SOLID.has(s.m.cls!)).length;
  const slips = n - solid;
  const costliest = xs
    .filter((s) => COSTLY.has(s.m.cls!))
    .sort((a, b) => b.m.cpLoss - a.m.cpLoss)
    .slice(0, 5)
    .map((s) => ({ gameId: s.g.gameId, title: s.g.title, ply: s.m.ply, label: s.m.label, best: s.m.best?.san[0] ?? null, cls: s.m.cls, accuracy: s.acc }));
  const confidence = n >= T.high ? 'high' : n >= T.medium ? 'medium' : 'low';
  if (!n) return { score: null, elo: null, sample: 0, confidence, solid, slips, costliest };
  const acc = (n * wAcc(xs) + T.prior * overall.acc) / (n + T.prior);
  const acpl = (n * meanCpl(xs) + T.prior * overall.acpl) / (n + T.prior);
  return { score: Math.round(calibrate(acc)), elo: Math.round(acplToElo(acpl)), sample: n, confidence, solid, slips, costliest };
}

export function computeRadar(games: RadarGame[]): RadarResult {
  const byGame = games.map(scoreGame);
  const all = byGame.flat();
  const overall = { acc: wAcc(all), acpl: meanCpl(all) };
  const ax = (f: (s: Scored) => boolean) => axis(all.filter(f), overall);

  // αντοχή: κινήσεις σε σχεδόν χαμένη θέση και η επόμενη κίνηση μετά από δικό του λάθος
  const resil: Scored[] = [];
  let swing = 0;
  byGame.forEach((xs, gi) => {
    xs.forEach((s, i) => {
      if (s.winBefore < T.losing) resil.push(s);
      else if (i > 0 && (xs[i - 1].m.cls === 'mistake' || xs[i - 1].m.cls === 'blunder')) resil.push(s);
    });
    if (!xs.length) return;
    // σώθηκε χαμένη παρτίδα (+) ή χάθηκε κερδισμένη (−)
    if (Math.min(...xs.map((s) => s.winBefore)) <= T.saved && games[gi].result !== 'loss') swing++;
    if (Math.max(...xs.map((s) => s.winBefore)) >= T.collapse && games[gi].result === 'loss') swing--;
  });
  const resilience = axis([...new Set(resil)], overall);
  if (resilience.score !== null) resilience.score = Math.min(99, Math.max(0, resilience.score + swing * 4));

  return {
    axes: {
      openings: ax((s) => s.m.phase === 'opening'),
      tactics: ax((s) => s.m.phase !== 'opening' && s.forcing && s.sharp >= T.sharpGap),
      calculation: ax((s) => s.m.phase !== 'opening' && s.sharp >= T.sharpGap),
      positional: ax((s) => s.m.phase === 'middlegame' && s.sharp < T.sharpGap),
      defense: ax((s) => s.winBefore < T.worse),
      endgame: ax((s) => s.m.phase === 'endgame'),
      time: ax((s) => s.clock !== null && s.clock < T.lowTime),
      resilience,
    },
    accuracy: all.length ? Math.round(overall.acc) : null,
    elo: all.length ? Math.round(acplToElo(overall.acpl)) : null,
    games: games.length,
    moves: all.length,
  };
}
