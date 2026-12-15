/** App lessons (built-in collections): title, goal, intro, commented solution, and source, in the user's language. */
import { baseLang } from '../../core/lang.ts';
import { L, language } from '../i18n.ts';
import type { Puzzle } from './api.ts';

export interface LessonInfo {
  title: string;
  /** what the solver needs to achieve */
  goal: 'win' | 'draw';
  intro: string;
  /** key takeaway from the lesson */
  summary: string;
  /** solution in PGN with {comments} and (subvariations) */
  solution: string;
  article: string;
  url: string;
  /** public-domain book (e.g. "Chess Fundamentals"): title, author, year */
  book: string;
  author: string;
  year: number;
}

const text = (v: unknown): string => {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const b = baseLang(language());
    const x = o[b] ?? o.en ?? o.el;
    if (typeof x === 'string') return x;
  }
  return '';
};

export function lessonOf(p: Puzzle): LessonInfo | null {
  const m = p.meta;
  if (!m || m.lesson !== true) return null;
  const en = baseLang(language()) === 'en' && typeof m.solutionEn === 'string';
  return {
    title: text(m.title),
    goal: m.goal === 'draw' ? 'draw' : 'win',
    intro: text(m.intro),
    summary: text(m.summary),
    solution: en ? (m.solutionEn as string) : text(m.solution),
    article: text(m.article),
    url: text(m.url),
    book: text(m.book),
    author: text(m.author),
    year: typeof m.year === 'number' ? m.year : 0,
  };
}

/** "Goal: win as White". */
export function lessonGoal(color: 'white' | 'black', goal: 'win' | 'draw'): string {
  const w = color === 'white';
  return goal === 'win'
    ? L(`Στόχος: νίκη με τα ${w ? 'λευκά' : 'μαύρα'}.`, `Goal: ${w ? 'White' : 'Black'} wins.`)
    : L(`Στόχος: ισοπαλία με τα ${w ? 'λευκά' : 'μαύρα'}.`, `Goal: ${w ? 'White' : 'Black'} draws.`);
}

/** Evaluation (from the solver's perspective) that maintains the lesson goal, for off-solution moves. */
export function keepsLessonGoal(goal: 'win' | 'draw', v: number | null): boolean {
  if (v === null) return false;
  return goal === 'win' ? v >= 300 : v >= -100;
}

/** The learning side: the side to move, or the opposite side when the opponent moves first. */
export function lessonSide(fen: string, pre?: boolean): 'white' | 'black' {
  const whiteToMove = fen.split(' ')[1] !== 'b';
  return whiteToMove !== Boolean(pre) ? 'white' : 'black';
}
