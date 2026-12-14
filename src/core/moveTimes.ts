/** Ο χρόνος που ξόδεψε ο παίκτης σε κάθε κίνηση (για τον πίνακα κινήσεων). */
import type { GameNode } from './game.ts';

/** «1:02:03.4» / «9:56» → δευτερόλεπτα (null αν δεν διαβάζεται). */
export function clockSecs(s: string): number | null {
  if (!/^\d+(:\d+){0,2}(\.\d+)?$/.test(s)) return null;
  return s.split(':').reduce((t, p) => t * 60 + Number(p), 0);
}

/** Ο χρόνος κάθε κίνησης: το [%emt] αν υπάρχει, αλλιώς η διαφορά από το προηγούμενο ρολόι του ίδιου παίκτη. */
export function moveTimes(main: readonly Pick<GameNode, 'clock' | 'emt'>[]): Array<number | null> {
  return main.map((n, i) => {
    const emt = n.emt ? clockSecs(n.emt) : null;
    if (emt !== null) return emt;
    const now = n.clock ? clockSecs(n.clock) : null;
    const prev = i >= 2 && main[i - 2].clock ? clockSecs(main[i - 2].clock) : null;
    return now !== null && prev !== null ? Math.max(0, prev - now) : null;
  });
}
