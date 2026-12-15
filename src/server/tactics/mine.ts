/** 'My mistakes' source and Mistake Bank FSRS deck: the user's serious mistakes from analyzed games become Tactics puzzles. */
import { saveSource } from './catalog.ts';
import { storeCollection, type CollectionReport } from './collections.ts';
import type { Tactics } from './context.ts';
import { otherId } from './pack.ts';
import type { TacticsService } from './service.ts';
import { SOURCE_BY_KEY, type SourceDef } from './sources.ts';
import { F_INACTIVE, F_OWN } from './store.ts';

export const MINE_KEY = 'mine';

/** The 'My mistakes' source (fixed id 60 in sources.ts). */
export function mineSource(): SourceDef {
  const def = SOURCE_BY_KEY.get(MINE_KEY);
  if (!def) throw new Error('Λείπει η πηγή «Τα λάθη μου»');
  return def;
}

/** A mistake card as provided by game review. */
export interface OwnMistake {
  /** stable mistake id (becomes puzzle id: 1e9 + 60*1e7 + id) */
  id: number;
  /** starting position: one move before the mistake (with `pre`) */
  fen: string;
  /** line in UCI: the opponent's move (with `pre`) and the solution */
  line: string[];
  pre: boolean;
  /** themes (keys from puzzle-themes.json): phase, motifs */
  themes: string[];
  rating: number;
  /** game details for the solver (players, date, the move played...) */
  meta: Record<string, unknown>;
}

/** The puzzle id of a mistake. */
export const mistakePuzzleId = (mistakeId: number): number => otherId(mineSource().id, mistakeId);

/**
 * Writes all user mistakes as the "My Mistakes" source (upsert with stable ids; removed ones are
 * deleted or marked inactive if they have history) and syncs the "My Mistakes" deck to hold
 * these exact cards (new ones are due today, existing ones keep their FSRS state). Must run
 * inside the Tactics job queue (single writer to puzzles.sqlite at a time).
 */
export async function storeOwnMistakes(t: Tactics, svc: TacticsService, items: readonly OwnMistake[]): Promise<{ report: CollectionReport; deck: number; added: number; removed: number; active: number }> {
  const def = mineSource();
  const report = await storeCollection(
    t,
    def,
    items.map((m) => ({ seq: m.id, fen: m.fen, line: m.line, pre: m.pre, themes: m.themes, rating: m.rating, meta: m.meta, flags: F_OWN })),
  );
  saveSource(t.puzzles, def, { version: new Date().toISOString().slice(0, 10), info: { report: { ...report, samples: undefined } } });
  // cards ordered by mistakes (newest first, as provided)
  const active = new Set((t.puzzles.prep(`SELECT id FROM puzzle WHERE source_id = ? AND source_id <> 1 AND (flags & ${F_INACTIVE}) = 0`).all(def.id) as Array<{ id: number }>).map((r) => r.id));
  const ids = items.map((m) => otherId(def.id, m.id)).filter((id) => active.has(id));
  const deck = svc.mistakesDeck();
  const { added, removed } = svc.setDeckPuzzles(deck, ids);
  t.puzzlesChanged();
  return { report, deck, added, removed, active: ids.length };
}
