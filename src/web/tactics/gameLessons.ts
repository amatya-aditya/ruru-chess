/** Strategy lessons: annotated games from the server, and the user's progress in each (in ui settings). */
import { api } from '../api.ts';
import { language } from '../i18n.ts';
import { useApp } from '../store.ts';
import { setUiLater } from './store.ts';
import { canReviewLesson, type GameLessonMode, type GameProgress } from '../../core/strategy.ts';

export { canReviewLesson, type GameLessonMode, type GameProgress };

type Text2 = { el: string; en: string };

export interface GameLessonInfo {
  id: string;
  seq: number;
  white: string;
  black: string;
  event: string;
  year: number;
  result: string;
  opening: Text2;
  title: Text2;
  theme: Text2;
  intro: Text2;
  summary: Text2;
  annotator: string;
  /** lang: source book language if not English (in which case English is also a translation) */
  source: { book: string; author: string; year: number; game: number; lang?: 'de' };
}

export interface GameQuestion {
  /** target main-line ply (1 = White's first move) */
  ply: number;
  ask: Text2;
  /** moves suggested by the annotator (empty: none specified) */
  best: string[];
  /** annotator criticizes the move played */
  criticised?: boolean;
}

export interface GameLesson extends GameLessonInfo {
  pgn: Text2;
  questions: GameQuestion[];
}

export const gamesApi = {
  /** fen: position before the first question (list diagram) */
  list: () => api.get<{ items: Array<GameLessonInfo & { questions: number; fen: string }> }>('/api/tactics/games'),
  get: (id: string) => api.get<GameLesson>(`/api/tactics/games/${encodeURIComponent(id)}`),
};

/** Text in the user's language. */
export const tr = (t: Text2): string => (language() === 'el' ? t.el : t.en);

type ProgressMap = Record<string, GameProgress>;
// stable object: the selector must return the same reference when there is no progress
const NONE: ProgressMap = {};

export function useGameProgress(): ProgressMap {
  return useApp((s) => ((s.settings?.ui as Record<string, unknown> | undefined)?.gameLessons as ProgressMap | undefined) ?? NONE);
}

export function saveGameProgress(id: string, p: GameProgress): void {
  const cur = ((useApp.getState().settings?.ui as Record<string, unknown> | undefined)?.gameLessons as ProgressMap | undefined) ?? {};
  setUiLater({ gameLessons: { ...cur, [id]: p } });
}

/** Translated source book title where helpful (in English only for German books). */
const BOOK_TITLES: Record<string, Text2> = {
  'Chess Fundamentals': { el: 'Οι βάσεις του σκακιού', en: '' },
  'My Chess Career': { el: 'Η σκακιστική μου καριέρα', en: '' },
  'Der Schachwettkampf Lasker–Tarrasch': { el: 'Ο αγώνας Lasker–Tarrasch για το παγκόσμιο πρωτάθλημα', en: 'The Lasker–Tarrasch world championship match' },
  'Das Champion-Turnier zu Ostende im Jahre 1907': { el: 'Το τουρνουά πρωταθλητών της Οστάνδης, 1907', en: 'The Ostend championship tournament, 1907' },
};
export const bookTitle = (book: string): string => (BOOK_TITLES[book] ? tr(BOOK_TITLES[book]) : '');
