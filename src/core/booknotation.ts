/**
 * German piece notation in books (contributed by R. L.): K, D, T, L, S → K, Q, R, B, N.
 * Each letter maps 1-to-1, so text offsets (spans, line starts) remain unchanged.
 */

/** Convert German piece letters only before a move ("Sf3", "Dd1-e2") and on promotion ("e8=D"); prose stays untouched. */
export function germanPieceLetters(text: string): string {
  const pieces: Record<string, string> = { K: 'K', D: 'Q', T: 'R', L: 'B', S: 'N' };
  return text
    .replace(/(^|[^\p{L}\d_])([KDTLS])(?=[a-h]?[1-8]?[-x×:–—−]?[a-h][1-8](?![\p{L}\d]))/gu, (_m, pre: string, p: string) => pre + pieces[p])
    .replace(/([a-h][18]=?)([DTLS])(?=[+#?!]*(?:$|[^\p{L}\d]))/gu, (_m, square: string, p: string) => square + pieces[p]);
}

/**
 * German book detection: many piece moves including S (knight, unambiguous) and one of D/T/L,
 * with a clear majority over English Q/N/R. A single D is never enough.
 */
export function hasGermanPieceNotation(text: string): boolean {
  const counts = new Map<string, number>();
  for (const m of text.matchAll(/(^|[^\p{L}\d_])([DSTLQNR])(?=[a-h]?[1-8]?[-x×:–—−]?[a-h][1-8](?![\p{L}\d]))/gu)) {
    counts.set(m[2], (counts.get(m[2]) ?? 0) + 1);
  }
  const german = ['D', 'S', 'T', 'L'].reduce((n, c) => n + (counts.get(c) ?? 0), 0);
  const english = ['Q', 'N', 'R'].reduce((n, c) => n + (counts.get(c) ?? 0), 0);
  return (counts.get('S') ?? 0) > 0 && ['D', 'T', 'L'].some((c) => (counts.get(c) ?? 0) > 0) && german >= 4 && german >= 3 * english;
}

/** Same replacement across styled text spans: a letter split across two spans is also converted, preserving span boundaries. */
export function germanRuns<T extends { text: string }>(runs: T[]): T[] {
  const text = germanPieceLetters(runs.map((r) => r.text).join(''));
  let at = 0;
  return runs.map((r) => ({ ...r, text: text.slice(at, (at += r.text.length)) }));
}
