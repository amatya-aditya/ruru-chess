/**
 * "Study database" for the PDF panel: target database where a book's games and positions are saved (one entry each,
 * standard PGN). The selection is persisted per PDF (name + size), same as the current page.
 */
import { Position } from '../../core/chess.ts';
import { Game } from '../../core/game.ts';
import { writeGame } from '../../core/pgn.ts';
import { L } from '../i18n.ts';

const studyKey = (f: { name: string; size: number }) => `kb.pdfStudyDb:${f.name}:${f.size}`;

export function storedStudyDb(f: { name: string; size: number }): string | null {
  try {
    return localStorage.getItem(studyKey(f)) || null;
  } catch {
    return null;
  }
}

export function storeStudyDb(f: { name: string; size: number }, dbId: string | null): void {
  try {
    if (dbId) localStorage.setItem(studyKey(f), dbId);
    else localStorage.removeItem(studyKey(f));
  } catch {
    /* storage unavailable: user will pick again next time */
  }
}

/** Record `Event` tag: "<book title> · p. 45". */
export const bookEvent = (fileName: string, page: number) => `${fileName.replace(/\.(pdf|epub)$/i, '')} · ${L('σ.', 'p.')} ${page}`;

/** Empty `Event` (or "?"): filled with `event`. */
export function withEvent(headers: Record<string, string>, event: string): Record<string, string> {
  const e = headers.Event?.trim();
  return e && e !== '?' ? headers : { ...headers, Event: event };
}

/**
 * "Save all to database": one PGN with an exercise position per diagram (in page order, `Round`
 * 1..N). White to move, unless the black king would be in check (invalid position); unreadable positions
 * are skipped.
 */
export function diagramsPgn(fens: string[], event: string): { pgn: string; count: number } {
  const out: string[] = [];
  for (const fen of fens) {
    try {
      const parts = fen.split(' ');
      parts[1] = 'w';
      const p = Position.fromFen(parts.join(' '));
      if (p.isAttacked(p.kingSq[1], 0)) parts[1] = 'b';
      const g = new Game(Position.fromFen(parts.join(' ')).fen());
      g.headers.Event = event;
      g.headers.Round = String(out.length + 1);
      out.push(writeGame(g));
    } catch {
      /* invalid position */
    }
  }
  return { pgn: out.join('\n\n'), count: out.length };
}
