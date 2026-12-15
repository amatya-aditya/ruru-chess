/** Endgame lessons for viewing (like annotated games): data from the server and which ones the user watched to the end (ui settings). */
import { api } from '../api.ts';
import { useApp } from '../store.ts';
import { setUiLater } from './store.ts';

type Text2 = { el: string; en: string };

export interface EndgameLesson {
  seq: number;
  /** position in the lesson sequence */
  order: number;
  /** difficulty level */
  part: Text2;
  fen: string;
  /** opponent makes the first move */
  pre?: boolean;
  goal: 'win' | 'draw';
  rating: number;
  title: Text2;
  intro?: Text2;
  summary: Text2;
  /** moves in PGN with {comments} and (variations), identical in both languages */
  solution: Text2;
  source?: { article: string; oldid: number; url: string } | { book: string; author: string; year: number; chapter?: string };
}

export const endgameLessonsApi = {
  list: () => api.get<{ items: EndgameLesson[] }>('/api/tactics/endgame-lessons'),
};

/** Which lessons the user viewed to the end of the main line (seq) and which one was opened last. */
export interface EndgameSeen {
  seen: number[];
  last?: number;
}
// stable object: the selector must return the same reference when there is no progress
const NONE: EndgameSeen = { seen: [] };

const current = (): EndgameSeen => ((useApp.getState().settings?.ui as Record<string, unknown> | undefined)?.endgameLessons as EndgameSeen | undefined) ?? NONE;

export function useEndgameSeen(): EndgameSeen {
  return useApp((s) => ((s.settings?.ui as Record<string, unknown> | undefined)?.endgameLessons as EndgameSeen | undefined) ?? NONE);
}

export function markEndgameSeen(seq: number): void {
  const cur = current();
  if (!cur.seen.includes(seq)) setUiLater({ endgameLessons: { ...cur, seen: [...cur.seen, seq] } });
}

export function setLastEndgame(seq: number): void {
  const cur = current();
  if (cur.last !== seq) setUiLater({ endgameLessons: { ...cur, last: seq } });
}
