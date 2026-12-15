/**
 * "Merge games": numbered selected games (the 1st provides the main line), ↑ / ↓ for order, and
 * the Event title of the new game. The server (POST /api/db/:id/merge) writes it as a new game in the
 * same database; the originals remain untouched.
 */
import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { api, type GameRow } from '../api.ts';
import { L } from '../i18n.ts';
import { Dialog, Field } from './ui.tsx';

const known = (s: string) => (s && s !== '?' ? s : '');
const rowName = (r: GameRow) => [known(r.white), known(r.black)].filter(Boolean).join(' – ') || known(r.event) || L(`Παρτίδα #${r.id}`, `Game #${r.id}`);

/** `ids`: selected games in their initial order; `onOpen`: opens the new game in a board window. */
export function MergeDialog({ dbId, ids, onClose, onOpen }: { dbId: string; ids: number[]; onClose: () => void; onOpen: (gameId: number) => void }) {
  const [rows, setRows] = useState<GameRow[] | null>(null);
  const [event, setEvent] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  /** the new game after merging */
  const [done, setDone] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all(ids.map((id) => api.get<{ row: GameRow }>(`/api/db/${dbId}/game/${id}`).then((r) => r.row)))
      .then((list) => {
        if (!alive) return;
        setRows(list);
        setEvent(known(list[0]?.event ?? ''));
      })
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [dbId, ids]);

  const move = (i: number, d: -1 | 1) =>
    setRows((r) => {
      if (!r || !r[i + d]) return r;
      const a = [...r];
      [a[i], a[i + d]] = [a[i + d], a[i]];
      return a;
    });

  const merge = async () => {
    if (!rows || busy) return;
    setBusy(true);
    setErr('');
    try {
      const r = await api.post<{ id: number }>(`/api/db/${dbId}/merge`, { ids: rows.map((x) => x.id), event });
      setDone(r.id);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={L(`Συγχώνευση ${ids.length} παρτίδων`, `Merge ${ids.length} games`)}
      width={520}
      onClose={onClose}
      footer={
        done !== null ? (
          <>
            <button onClick={onClose}>{L('Κλείσιμο', 'Close')}</button>
            <button
              className="primary"
              onClick={() => {
                onOpen(done);
                onClose();
              }}
            >
              {L('Άνοιγμα παρτίδας', 'Open game')}
            </button>
          </>
        ) : (
          <>
            {err && <span className="error-text small">{err}</span>}
            <button onClick={onClose}>{L('Άκυρο', 'Cancel')}</button>
            <button className="primary" disabled={!rows || busy} onClick={() => void merge()}>
              {busy ? L('Συγχώνευση…', 'Merging…') : L('Συγχώνευση', 'Merge')}
            </button>
          </>
        )
      }
    >
      {done !== null ? (
        <p className="merge-done" role="status">
          {L(
            `Η συγχωνευμένη παρτίδα αποθηκεύτηκε ως νέα (#${done}) στην ίδια βάση. Οι ${ids.length} αρχικές έμειναν όπως ήταν.`,
            `The merged game was saved as a new game (#${done}) in the same database. The ${ids.length} original games were left unchanged.`,
          )}
        </p>
      ) : !rows ? (
        <p className="muted">{err ? '' : L('Φόρτωση…', 'Loading…')}</p>
      ) : (
        <>
          <p className="muted small merge-hint">
            {L(
              'Η 1η δίνει την κύρια γραμμή· οι επόμενες μπαίνουν ως βαριάντες εκεί όπου αποκλίνουν, με τα σχόλια, τα σύμβολα και τις βαριάντες τους.',
              'The 1st gives the main line; the others are added as variations where they diverge, with their comments, symbols and variations.',
            )}
          </p>
          <ol className="merge-list" aria-label={L('Σειρά συγχώνευσης', 'Merge order')}>
            {rows.map((r, i) => (
              <li key={r.id} className={i === 0 ? 'main' : undefined}>
                <span className="merge-no">{i + 1}</span>
                <span className="merge-name">
                  <b>{rowName(r)}</b>
                  <span className="muted small">
                    #{r.id}
                    {known(r.event) && rowName(r) !== known(r.event) ? ` · ${r.event}` : ''} · {L(`${Math.ceil(r.plies / 2)} κιν.`, `${Math.ceil(r.plies / 2)} mv.`)}
                  </span>
                </span>
                {i === 0 && <span className="merge-main">{L('Κύρια γραμμή', 'Main line')}</span>}
                <button className="icon-btn" title={L('Πιο πάνω', 'Move up')} disabled={i === 0 || busy} onClick={() => move(i, -1)}>
                  <ArrowUp size={14} />
                </button>
                <button className="icon-btn" title={L('Πιο κάτω', 'Move down')} disabled={i === rows.length - 1 || busy} onClick={() => move(i, 1)}>
                  <ArrowDown size={14} />
                </button>
              </li>
            ))}
          </ol>
          <Field label={L('Τίτλος (Event) της νέας παρτίδας', 'Title (Event) of the new game')} wide>
            <input value={event} disabled={busy} onChange={(e) => setEvent(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void merge()} />
          </Field>
        </>
      )}
    </Dialog>
  );
}
