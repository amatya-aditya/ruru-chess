/** Annotation symbols (NAG) as displayed by Ruru. */

export const NAG_SYMBOLS: Record<number, string> = {
  1: '!',
  2: '?',
  3: '!!',
  4: '??',
  5: '!?',
  6: '?!',
  7: '□',
  8: '□',
  10: '=',
  11: '=',
  12: '=',
  13: '∞',
  14: '⩲',
  15: '⩱',
  16: '±',
  17: '∓',
  18: '+−',
  19: '−+',
  20: '+−',
  21: '−+',
  22: '⨀',
  23: '⨀',
  32: '⟳',
  33: '⟳',
  36: '↑',
  37: '↑',
  40: '→',
  41: '→',
  44: '=/∞',
  45: '=/∞',
  132: '⇆',
  133: '⇆',
  138: '⊕',
  139: '⊕',
  140: '∆',
  141: '∇',
  142: '⌓',
  143: '≤',
  144: '=',
  145: 'RR',
  146: 'N',
};

/** NAG names for the annotation palette. */
export const NAG_NAMES: Record<number, { el: string; en: string }> = {
  1: { el: 'Καλή κίνηση', en: 'Good move' },
  2: { el: 'Λάθος', en: 'Mistake' },
  3: { el: 'Εξαιρετική κίνηση', en: 'Brilliant move' },
  4: { el: 'Σοβαρό λάθος', en: 'Blunder' },
  5: { el: 'Ενδιαφέρουσα κίνηση', en: 'Interesting move' },
  6: { el: 'Αμφίβολη κίνηση', en: 'Dubious move' },
  7: { el: 'Μοναδική κίνηση', en: 'Only move' },
  10: { el: 'Ίση θέση', en: 'Equal' },
  13: { el: 'Ασαφής θέση', en: 'Unclear' },
  14: { el: 'Ελαφρά καλύτερα τα λευκά', en: 'White is slightly better' },
  15: { el: 'Ελαφρά καλύτερα τα μαύρα', en: 'Black is slightly better' },
  16: { el: 'Καλύτερα τα λευκά', en: 'White is better' },
  17: { el: 'Καλύτερα τα μαύρα', en: 'Black is better' },
  18: { el: 'Κερδίζουν τα λευκά', en: 'White is winning' },
  19: { el: 'Κερδίζουν τα μαύρα', en: 'Black is winning' },
  22: { el: 'Τσουγκτσβάνγκ', en: 'Zugzwang' },
  32: { el: 'Προβάδισμα ανάπτυξης', en: 'Development advantage' },
  36: { el: 'Πρωτοβουλία', en: 'Initiative' },
  40: { el: 'Έχει την επίθεση', en: 'Has the attack' },
  44: { el: 'Αντιστάθμισμα', en: 'Compensation' },
  132: { el: 'Αντεπίθεση', en: 'Counterplay' },
  138: { el: 'Πίεση χρόνου (Zeitnot)', en: 'Time trouble (zeitnot)' },
  140: { el: 'Σχεδιάζει', en: 'Planning' },
  141: { el: 'Για να εμποδίσει', en: 'To prevent' },
  142: { el: 'Προτιμότερη επιλογή', en: 'Stronger option' },
  143: { el: 'Κατώτερη επιλογή', en: 'Weaker option' },
  144: { el: 'Εξίσου καλή επιλογή', en: 'Equally good option' },
  145: { el: 'Σχόλιο σύνταξης', en: 'Editorial comment' },
  146: { el: 'Καινοτομία', en: 'Novelty' },
};

/** Palette groups: move / evaluation / other. */
export const MOVE_NAGS = [1, 2, 3, 4, 5, 6, 7];
export const EVAL_NAGS = [18, 16, 14, 10, 13, 44, 15, 17, 19];
export const OTHER_NAGS = [146, 22, 32, 36, 40, 132, 138, 140, 142, 145];

/**
 * Symbol groups: each move has at most one move symbol, one
 * position evaluation, and one prefix (including PGN White/Black variants).
 * Novelty stays separate so it can coexist with an evaluation.
 */
export const NAG_GROUPS = {
  move: [1, 2, 3, 4, 5, 6, 7, 8, 9, 22, 23],
  eval: [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 32, 33, 36, 37, 40, 41, 44, 45, 132, 133, 138, 139],
  novelty: [146],
  prefix: [140, 141, 142, 143, 144, 145],
};

/** Context menu submenus, ordered by PGN NAG number. */
export const MENU_NAGS = {
  move: [1, 2, 3, 4, 5, 6, 7, 22],
  eval: [10, 13, 14, 15, 16, 17, 18, 19, 32, 36, 40, 44, 132, 138, 146],
  prefix: [140, 141, 142, 143, 144, 145],
};

/** Group a NAG belongs to (alone if it belongs to none). */
export function nagGroup(n: number): number[] {
  return Object.values(NAG_GROUPS).find((g) => g.includes(n)) ?? [n];
}

/** Same symbol from the same group (e.g. $40 and $41 "with the attack"). */
export function sameNag(a: number, b: number): boolean {
  return a === b || (nagGroup(a) === nagGroup(b) && nagSymbol(a) === nagSymbol(b));
}

/**
 * Text symbols -> NAG (typing, PGN). Side-specific ones use White's number. Matches what
 * the book parser's `nagsOf` reads (verified by tests/nag.test.ts).
 */
export const TEXT_TO_NAG: Readonly<Record<string, number>> = {
  '!': 1,
  '?': 2,
  '!!': 3,
  '??': 4,
  '!?': 5,
  '?!': 6,
  '□': 7,
  '=': 10,
  '∞': 13,
  '+=': 14,
  '+/=': 14,
  '⩲': 14,
  '=+': 15,
  '=/+': 15,
  '⩱': 15,
  '+/-': 16,
  '±': 16,
  '-/+': 17,
  '∓': 17,
  '+-': 18,
  '+−': 18,
  '-+': 19,
  '−+': 19,
  '=/∞': 44,
  '=∞': 44,
  '⯹': 44,
  '~': 13,
  '=/~': 44,
  '⨀': 22,
  '⊙': 22,
  '⟳': 32,
  '↻': 32,
  '↑': 36,
  '→': 40,
  '⇄': 132,
  '⇆': 132,
  '⊕': 138,
  '⨁': 138,
  N: 146,
};

/**
 * Converts a text symbol to a NAG (0 if unrecognized). Only checks own keys of the table: it is a plain
 * object, so words like "toString" or "__proto__" would otherwise match `Object.prototype` properties.
 */
export function textToNag(s: string): number {
  return Object.hasOwn(TEXT_TO_NAG, s) ? TEXT_TO_NAG[s] : 0;
}

/** Whether the text is a prefix of any symbol (for incremental typing like "+", "+/", "+/-"). */
export function isNagTextPrefix(s: string): boolean {
  return Object.keys(TEXT_TO_NAG).some((k) => k.startsWith(s));
}

export function nagSymbol(n: number): string {
  return NAG_SYMBOLS[n] ?? `$${n}`;
}

/** Move quality symbols that receive color styling (notation, board badge), mapped to their color name. */
export const NAG_QUALITY: Record<number, 'good' | 'mistake' | 'brilliant' | 'blunder' | 'interesting' | 'dubious'> = {
  1: 'good',
  2: 'mistake',
  3: 'brilliant',
  4: 'blunder',
  5: 'interesting',
  6: 'dubious',
};

/** Move quality symbol of a move (!!, !, !?, ?!, ?, ??); 0 if none. */
export function qualityNag(nags: readonly number[]): number {
  return nags.find((n) => n in NAG_QUALITY) ?? 0;
}

/** Whether the NAG applies to the move itself (rendered attached to SAN). */
export function isMoveNag(n: number): boolean {
  return (n >= 1 && n <= 9) || n === 22 || n === 23;
}

/** Prefix symbol (∆, ⌓, ...): rendered before the move. */
export function isPrefixNag(n: number): boolean {
  return n >= 140 && n <= 145;
}
