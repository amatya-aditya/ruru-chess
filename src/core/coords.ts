/**
 * Εκπαιδευτής «Συντεταγμένες»: ποια τετράγωνα ρωτά (εύρος γραμμών / στηλών, τυχαία ή πρώτα τα αδύναμα) και πόσο
 * καλά τα ξέρεις (σωστά, βεβαιότητα, ταχύτητα: για τον χάρτη και την επιλογή «αδύναμα»). Τετράγωνα ως «e4».
 */

export interface SquareStats {
  /** προσπάθειες */
  a: number;
  /** σωστές */
  c: number;
  /** ms των σωστών, συνολικά */
  ms: number;
}
export type CoordStats = Record<string, SquareStats>;

/** μετά από τόσες προσπάθειες ένα τετράγωνο θεωρείται «γνωστό» με βεβαιότητα */
const CONFIDENT = 10;
const FAST_MS = 700;
const SLOW_MS = 5000;

export const FILES = 'abcdefgh';
export const RANKS = '12345678';

/** Τα τετράγωνα του εύρους (γραμμές × στήλες). */
export const squarePool = (files: string, ranks: string): string[] => [...FILES].filter((f) => files.includes(f)).flatMap((f) => [...RANKS].filter((r) => ranks.includes(r)).map((r) => f + r));

/** 0 (άγνωστο) ως 1 (σίγουρο και γρήγορο): σωστά × βεβαιότητα × ταχύτητα. */
export function strength(s?: SquareStats): number {
  if (!s?.a || !s.c) return 0;
  const speed = 0.4 + 0.6 * Math.min(1, Math.max(0, (SLOW_MS - s.ms / s.c) / (SLOW_MS - FAST_MS)));
  return (s.c / s.a) * Math.min(s.a / CONFIDENT, 1) * speed;
}

/** Πόσο χρειάζεται εξάσκηση: τα αδύναμα και τα λίγο δοκιμασμένα πολύ περισσότερο. */
const need = (s?: SquareStats): number => 1 + (1 - strength(s)) * 5 + (Math.max(0, CONFIDENT - (s?.a ?? 0)) / CONFIDENT) * 5;

/** Το επόμενο τετράγωνο, όχι ίδιο με το `prev` (αν γίνεται). Με `stats`: πρώτα τα αδύναμα· αλλιώς τυχαία. */
export function pickSquare(pool: readonly string[], prev: string | null, stats: CoordStats | null, rand = Math.random): string {
  const cands = pool.length > 1 ? pool.filter((s) => s !== prev) : pool;
  if (!stats) return cands[Math.floor(rand() * cands.length)];
  const w = cands.map((s) => need(stats[s]));
  let roll = rand() * w.reduce((x, y) => x + y, 0);
  for (let i = 0; i < cands.length; i++) if ((roll -= w[i]) <= 0) return cands[i];
  return cands[cands.length - 1];
}

/** Η απάντηση στο τετράγωνο που ζητήθηκε (`ms`: πόσο άργησε). */
export function recordAnswer(stats: CoordStats, sq: string, ok: boolean, ms: number): CoordStats {
  const p = stats[sq] ?? { a: 0, c: 0, ms: 0 };
  return { ...stats, [sq]: { a: p.a + 1, c: p.c + (ok ? 1 : 0), ms: p.ms + (ok ? Math.max(0, ms) : 0) } };
}

/** `n` επιλογές (η σωστή και άλλες από το εύρος), ανακατεμένες. */
export function choicesFor(target: string, pool: readonly string[], n: number, rand = Math.random): string[] {
  const set = new Set([target]);
  const others = pool.filter((s) => s !== target);
  while (set.size < Math.min(n, others.length + 1)) set.add(others[Math.floor(rand() * others.length)]);
  const out = [...set];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
