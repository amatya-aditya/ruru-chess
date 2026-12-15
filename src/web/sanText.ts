/** Notation format: figurines (♘f3), English (Nf3), or Greek letters (Ιf3). */

export type NotationStyle = 'figurine' | 'letters' | 'greek';

const FIGURINES: Record<string, string> = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };
const GREEK: Record<string, string> = { K: 'Ρ', Q: 'Β', R: 'Π', B: 'Α', N: 'Ι' };

/** SAN as plain text in the user's chosen format (for tooltips, printing, copying). */
export function displaySan(san: string, style: NotationStyle): string {
  if (style === 'letters') return san;
  const map = style === 'figurine' ? FIGURINES : GREEK;
  return san.replace(/[KQRBN]/g, (c) => map[c] ?? c);
}
