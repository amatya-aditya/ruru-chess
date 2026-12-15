/**
 * Name Editor dialog: bulk rename or merge Players, Events, Sites, and Annotators
 * across an entire database with live game counts and merge conflict warning.
 */
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Search } from 'lucide-react';
import { api, type DbInfo } from '../api.ts';
import { L, fmtNum } from '../i18n.ts';
import { reportError, useApp } from '../store.ts';
import { AutocompleteInput, type DictName, type NameEntry } from './AutocompleteInput.tsx';
import { Dialog, Field } from './ui.tsx';

export interface NameEditorDialogProps {
  db: DbInfo;
  initialKind?: DictName;
  initialFrom?: string;
  onClose: () => void;
  onRenamed?: (res: { kind: DictName; from: string; to: string; games: number; merged: boolean }) => void;
}

const KINDS: ReadonlyArray<{ id: DictName; el: string; en: string }> = [
  { id: 'players', el: 'Παίκτες', en: 'Players' },
  { id: 'events', el: 'Τουρνουά', en: 'Events' },
  { id: 'sites', el: 'Τόποι', en: 'Sites' },
  { id: 'annotators', el: 'Σχολιαστές', en: 'Annotators' },
];

export function NameEditorDialog({ db, initialKind = 'players', initialFrom, onClose, onRenamed }: NameEditorDialogProps) {
  const toast = useApp((s) => s.toast);
  const [kind, setKind] = useState<DictName>(initialKind);
  const [filter, setFilter] = useState('');
  const [rows, setRows] = useState<NameEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [reloadSeq, setReloadSeq] = useState(0);

  const [selected, setSelected] = useState<{ name: string; games: number | null } | null>(
    initialFrom ? { name: initialFrom, games: null } : null,
  );
  const [to, setTo] = useState(initialFrom ?? '');
  const [mergeTarget, setMergeTarget] = useState<NameEntry | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const listSeq = useRef(0);
  const mergeSeq = useRef(0);

  // Load filtered dictionary list with game counts
  useEffect(() => {
    const reqId = ++listSeq.current;
    setLoading(true);
    const t = setTimeout(() => {
      api
        .get<NameEntry[]>(`/api/db/${db.id}/names?kind=${kind}&q=${encodeURIComponent(filter)}&limit=150&counts=1`)
        .then((res) => {
          if (listSeq.current !== reqId) return;
          setRows(Array.isArray(res) ? res : []);
        })
        .catch((e) => {
          if (listSeq.current === reqId) reportError(e);
        })
        .finally(() => {
          if (listSeq.current === reqId) setLoading(false);
        });
    }, 120);
    return () => clearTimeout(t);
  }, [db.id, kind, filter, reloadSeq]);

  // Resolve exact game count for initialFrom (or selected entry when count is null)
  useEffect(() => {
    if (!selected || selected.games !== null) return;
    const hit = rows.find((r) => r.name === selected.name);
    if (hit && typeof hit.games === 'number') {
      setSelected({ name: selected.name, games: hit.games });
      return;
    }
    let cancelled = false;
    api
      .get<NameEntry[]>(`/api/db/${db.id}/names?kind=${kind}&q=${encodeURIComponent(selected.name)}&limit=10&counts=1`)
      .then((res) => {
        if (cancelled) return;
        const exact = (Array.isArray(res) ? res : []).find((r) => r.name === selected.name);
        if (exact && typeof exact.games === 'number') {
          setSelected((cur) => (cur && cur.name === selected.name ? { name: cur.name, games: exact.games! } : cur));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [db.id, kind, selected, rows]);

  // Detect whether `to.trim()` already exists in this dictionary (merge warning)
  const toTrim = to.trim();
  const fromName = selected?.name ?? '';
  useEffect(() => {
    if (!fromName || !toTrim || toTrim === fromName) {
      setMergeTarget(null);
      return;
    }
    const reqId = ++mergeSeq.current;
    const t = setTimeout(() => {
      api
        .get<NameEntry[]>(`/api/db/${db.id}/names?kind=${kind}&q=${encodeURIComponent(toTrim)}&limit=10&counts=1`)
        .then((res) => {
          if (mergeSeq.current !== reqId) return;
          const exact = (Array.isArray(res) ? res : []).find((item) => item.name === toTrim && item.name !== fromName) ?? null;
          setMergeTarget(exact);
        })
        .catch(() => {
          if (mergeSeq.current === reqId) setMergeTarget(null);
        });
    }, 140);
    return () => clearTimeout(t);
  }, [db.id, kind, fromName, toTrim]);

  const switchKind = (next: DictName) => {
    if (next === kind) return;
    setKind(next);
    setFilter('');
    setSelected(null);
    setTo('');
    setMergeTarget(null);
    setErr(null);
  };

  const selectRow = (r: NameEntry) => {
    setSelected({ name: r.name, games: r.games ?? 0 });
    setTo(r.name);
    setMergeTarget(null);
    setErr(null);
  };

  const invalidTo = !toTrim || toTrim === '?' || toTrim === '-';
  const canSubmit = Boolean(selected && !saving && !invalidTo && toTrim !== selected.name);

  const submit = async () => {
    if (!selected || !canSubmit) return;
    setSaving(true);
    setErr(null);
    try {
      const res = await api.post<{ ok: boolean; games: number; merged: boolean; from: string; to: string }>(`/api/db/${db.id}/names/rename`, {
        kind,
        from: selected.name,
        to: toTrim,
      });
      toast(
        res.merged
          ? L(
              `Συγχωνεύτηκαν «${res.from}» -> «${res.to}» (${fmtNum(res.games)} παρτίδες)`,
              `Merged "${res.from}" -> "${res.to}" (${fmtNum(res.games)} games)`,
            )
          : L(
              `Μετονομάστηκε «${res.from}» -> «${res.to}» (${fmtNum(res.games)} παρτίδες)`,
              `Renamed "${res.from}" -> "${res.to}" (${fmtNum(res.games)} games)`,
            ),
        'ok',
      );
      setSelected({ name: res.to, games: null });
      setTo(res.to);
      setMergeTarget(null);
      setReloadSeq((n) => n + 1);
      void useApp.getState().refreshLibrary();
      onRenamed?.({ kind, from: res.from, to: res.to, games: res.games, merged: res.merged });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const fromGames = selected?.games ?? 0;

  return (
    <Dialog
      title={`${L('Επεξεργασία ονομάτων', 'Name editor')} · ${db.name}`}
      onClose={onClose}
      width={660}
      footer={
        <>
          <button type="button" onClick={onClose}>
            {L('Κλείσιμο', 'Close')}
          </button>
          <button type="button" className="primary" disabled={!canSubmit} onClick={() => void submit()}>
            {saving
              ? L('Εφαρμογή…', 'Applying…')
              : mergeTarget
                ? L('Συγχώνευση', 'Merge')
                : L('Μετονομασία', 'Rename')}
          </button>
        </>
      }
    >
      <div className="name-editor">
        <div className="seg name-editor-tabs" role="tablist" aria-label={L('Κατηγορία ονομάτων', 'Name category')}>
          {KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              role="tab"
              aria-selected={kind === k.id}
              className={kind === k.id ? 'on' : ''}
              onClick={() => switchKind(k.id)}
            >
              {L(k.el, k.en)}
            </button>
          ))}
        </div>

        <div className="search-box">
          <Search size={14} aria-hidden />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={L('Φίλτρο ονομάτων…', 'Filter names…')}
            aria-label={L('Φίλτρο ονομάτων', 'Filter names')}
          />
        </div>

        <div className="name-editor-list" role="listbox" aria-label={L('Ονόματα στη βάση', 'Names in database')}>
          {rows.map((r) => {
            const isSel = selected?.name === r.name;
            return (
              <button
                key={r.id}
                type="button"
                role="option"
                aria-selected={isSel}
                className={`name-editor-row${isSel ? ' sel' : ''}`}
                onClick={() => selectRow(r)}
              >
                <span className="ne-name">{r.name}</span>
                <span className="ne-cnt tnum">{fmtNum(r.games ?? 0)}</span>
              </button>
            );
          })}
          {!rows.length && !loading && (
            <div className="muted small pad">{L('Δεν βρέθηκαν ονόματα.', 'No names found.')}</div>
          )}
          {loading && !rows.length && (
            <div className="muted small pad">{L('Φόρτωση…', 'Loading…')}</div>
          )}
        </div>

        {selected ? (
          <div className="name-editor-form">
            <Field label={L('Τρέχον όνομα', 'Current name')} wide>
              <div className="name-editor-cur">
                <span className="ne-cur-name">{selected.name}</span>
                {selected.games !== null && (
                  <span className="ne-cur-cnt tnum">
                    {selected.games === 1
                      ? L('1 παρτίδα', '1 game')
                      : L(`${fmtNum(selected.games)} παρτίδες`, `${fmtNum(selected.games)} games`)}
                  </span>
                )}
              </div>
            </Field>
            <Field label={L('Νέο όνομα', 'New name')} wide>
              <AutocompleteInput
                value={to}
                onChange={(v) => {
                  setTo(v);
                  setErr(null);
                }}
                dbId={db.id}
                kind={kind}
                ariaLabel={L('Νέο όνομα', 'New name')}
                placeholder={L('Πληκτρολόγησε νέο όνομα ή διάλεξε υπάρχον για συγχώνευση…', 'Type a new name or pick an existing one to merge…')}
              />
            </Field>
            {mergeTarget && (
              <div className="name-merge-warn" role="alert">
                <AlertTriangle size={15} aria-hidden />
                <span>
                  {L(
                    `Το «${toTrim}» υπάρχει ήδη σε αυτή τη βάση. Οι ${fmtNum(fromGames)} παρτίδες του «${selected.name}» θα συγχωνευτούν σε αυτό.`,
                    `“${toTrim}” already exists in this database. All ${fmtNum(fromGames)} games of “${selected.name}” will be merged into it.`,
                  )}
                </span>
              </div>
            )}
            {err && (
              <div className="form-err" role="alert">
                {err}
              </div>
            )}
          </div>
        ) : (
          <p className="muted small name-editor-hint">
            {L(
              'Διάλεξε ένα όνομα από τη λίστα για μαζική μετονομασία ή συγχώνευση σε όλες τις παρτίδες της βάσης.',
              'Pick a name from the list to rename or merge it across all games in this database.',
            )}
          </p>
        )}
      </div>
    </Dialog>
  );
}
