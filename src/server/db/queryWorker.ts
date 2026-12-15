/**
 * Worker for heavy list queries/sorting (e.g. 12M games),
 * using its own DB connection so the server stays responsive.
 */
import { parentPort } from 'node:worker_threads';
import { GameDatabase, type SearchCriteria } from './store.ts';

interface Msg {
  id: number;
  file: string;
  /** 'doubles': duplicate game IDs instead of a list */
  op?: 'doubles';
  filter: SearchCriteria | null;
  baseIds: Int32Array | null;
  sort: { col: string; desc: boolean } | null;
  /**
   * database being imported (count and id before import): read-only connection scoped
   * to this request so it does not write or hold the file open
   */
  growing?: GameDatabase['growing'];
}

const open = new Map<string, GameDatabase>();

parentPort!.on('message', (m: Msg | { type: 'close'; file: string }) => {
  if ('type' in m) {
    open.get(m.file)?.close();
    open.delete(m.file);
    return;
  }
  let db: GameDatabase | undefined;
  try {
    if (m.growing) {
      db = new GameDatabase(m.file, { reader: true });
      db.growing = m.growing;
    } else {
      db = open.get(m.file);
      if (!db) open.set(m.file, (db = new GameDatabase(m.file)));
      // the server may have written to the database since the previous request
      db.syncCounts();
    }
    let ids: Int32Array;
    if (m.op === 'doubles') {
      ids = db.doubleIds((done, total) => parentPort!.postMessage({ id: m.id, progress: { done, total } }));
    } else if (m.filter) {
      ids = db.search(m.filter);
      if (m.baseIds) {
        const allowed = new Set(m.baseIds);
        ids = ids.filter((x) => allowed.has(x));
      }
    } else {
      ids = m.baseIds ?? db.allIds();
    }
    if (m.sort && m.sort.col !== 'id') ids = db.sortIds(ids, m.sort.col, m.sort.desc);
    else if (m.sort?.desc) ids = ids.slice().reverse();
    parentPort!.postMessage({ id: m.id, ids }, [ids.buffer as ArrayBuffer]);
  } catch (e) {
    parentPort!.postMessage({ id: m.id, error: (e as Error).message });
  } finally {
    if (m.growing) db?.close();
  }
});
