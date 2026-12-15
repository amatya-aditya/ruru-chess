/** Pure progress and opening-mode logic for strategy lessons (no browser globals). */

/** Lesson progress: furthest revealed ply and user answers (ply -> SAN, '' = "show me"). */
export interface GameProgress {
  revealed: number;
  answers: Record<string, string>;
  done?: boolean;
  /** whether all questions in the lesson have been answered (right or wrong) at least once */
  allAnswered?: boolean;
}

export type GameLessonMode = 'lesson' | 'again' | 'review';

/** "Browse / Review" is shown only once the user has attempted all exercises in the game (right or wrong). */
export function canReviewLesson(p: GameProgress | undefined, totalQuestions: number): boolean {
  if (!p) return false;
  if (p.allAnswered) return true;
  if (totalQuestions > 0) return Object.keys(p.answers ?? {}).length >= totalQuestions;
  return Boolean(p.done);
}
