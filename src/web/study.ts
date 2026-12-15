/**
 * "Continue study": the last database game the user studied and the move where they left off (stored in ui settings,
 * `lastStudy`). Written by the game tab and displayed in Databases with a "Continue" button.
 */
import { useApp } from './store.ts';
import { setUiLater } from './tactics/store.ts';

export interface StudyRecord {
  dbId: string;
  gameId: number;
  /** "White - Black" (or the event) */
  title: string;
  event: string;
  /** mainline ply */
  ply: number;
  /** timestamp (ms) */
  at?: number;
}

const same = (a: StudyRecord | null | undefined, b: StudyRecord) => Boolean(a && a.dbId === b.dbId && a.gameId === b.gameId && a.ply === b.ply && a.title === b.title);

export function rememberStudy(r: StudyRecord): void {
  const cur = (useApp.getState().settings?.ui as Record<string, unknown> | undefined)?.lastStudy as StudyRecord | null | undefined;
  // same game and move within one minute: no-op (avoid unnecessary settings writes)
  if (same(cur, r) && Date.now() - (cur?.at ?? 0) < 60_000) return;
  setUiLater({ lastStudy: { ...r, at: Date.now() } });
}

export function forgetStudy(): void {
  setUiLater({ lastStudy: null });
}

export function useLastStudy(): StudyRecord | null {
  return useApp((s) => ((s.settings?.ui as Record<string, unknown> | undefined)?.lastStudy as StudyRecord | null | undefined) ?? null);
}
