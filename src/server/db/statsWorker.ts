/**
 * Recompute legacy database stats (single scan of all games: takes seconds on
 * multi-million-game databases) off the main server thread.
 */
import { workerData } from 'node:worker_threads';
import { GameDatabase } from './store.ts';

const db = new GameDatabase(workerData as string);
try {
  db.refreshStats();
} finally {
  db.close();
}
