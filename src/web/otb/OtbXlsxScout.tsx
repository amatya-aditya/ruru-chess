/**
 * Local analysis of Chess-Results participant lists (`.xlsx`) - 100% local, no scraping and no PII storage.
 * Displays only objective field stats (total, avg Elo, Top-10, titles, federations)
 * and a 1-click "Prep" button per player.
 */
import { useMemo, useRef, useState, type DragEvent } from 'react';
import { ExternalLink, FileSpreadsheet, Search, Target, Upload, X } from 'lucide-react';
import { normalizeSearchText, type XlsxScoutResult } from '../../core/otb.ts';
import { api } from '../api.ts';
import { L } from '../i18n.ts';
import { PREP_TAB, reportError, useApp } from '../store.ts';
import { requestPrep } from '../prep/request.ts';

function bufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

interface Props {
  result: XlsxScoutResult | null;
  onResult: (res: XlsxScoutResult | null) => void;
  compact?: boolean;
  chessResultsUrl?: string;
  onOpenExternal?: (url: string) => void;
}

export function OtbXlsxScout({
  result,
  onResult,
  compact = false,
  chessResultsUrl = 'https://chess-results.com/',
  onOpenExternal,
}: Props) {
  const openTab = useApp((s) => s.openTab);
  const toast = useApp((s) => s.toast);
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) {
      setError(L('Επίλεξε αρχείο Excel (.xlsx) εξαγμένο από το Chess-Results.', 'Please choose an Excel (.xlsx) file exported from Chess-Results.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const base64 = bufferToBase64(await file.arrayBuffer());
      const res = await api.post<XlsxScoutResult>('/api/otb/scout-xlsx', { fileName: file.name, base64 });
      onResult(res);
      setQuery('');
    } catch (e) {
      const msg = (e as Error).message || L('Αποτυχία ανάγνωσης .xlsx.', 'Failed to parse .xlsx file.');
      setError(msg);
      reportError(e);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    void handleFile(file);
  };

  const filteredPlayers = useMemo(() => {
    if (!result) return [];
    const q = normalizeSearchText(query.trim());
    if (!q) return result.players;
    return result.players.filter((p) => {
      const hay = normalizeSearchText(`${p.title} ${p.name} ${p.fed} ${p.fideId ?? ''}`);
      return hay.includes(q);
    });
  }, [result, query]);

  const handlePrep = (name: string) => {
    requestPrep({ name });
    openTab(PREP_TAB);
    toast(L(`Άνοιξε η Προετοιμασία για «${name}».`, `Opened Opponent Preparation for “${name}”.`), 'info');
  };

  const titleSummary = useMemo(() => {
    if (!result) return [];
    const t = result.stats.titles;
    const order: Array<[string, number]> = [
      ['GM', t.GM],
      ['IM', t.IM],
      ['FM', t.FM],
      ['WGM', t.WGM],
      ['WIM', t.WIM],
      ['CM', t.CM],
      ['WFM', t.WFM],
      ['WCM', t.WCM],
    ];
    return order.filter(([, n]) => n > 0);
  }, [result]);

  return (
    <div className={`otb-scout${compact ? ' compact' : ''}`}>
      <div className="otb-scout-head">
        <div className="otb-scout-title">
          <FileSpreadsheet size={16} />
          <div>
            <strong>{L('Ανάλυση Λίστας Συμμετεχόντων (.xlsx)', 'Participant List Scout (.xlsx)')}</strong>
            <span>
              {L(
                'Κατέβασε το Excel από το Chess-Results και ρίξ’ το εδώ — 100% τοπικά, χωρίς αποθήκευση δεδομένων.',
                'Download the Excel list from Chess-Results and drop it here — 100% local, never stored.',
              )}
            </span>
          </div>
        </div>
        <div className="otb-scout-actions">
          {onOpenExternal && (
            <button
              onClick={() => onOpenExternal(chessResultsUrl)}
              title={L('Άνοιγμα Chess-Results στον browser σου για λήψη .xlsx', 'Open Chess-Results in your browser to download .xlsx')}
            >
              Chess-Results
              <ExternalLink size={12} />
            </button>
          )}
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx"
            style={{ display: 'none' }}
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
          <button onClick={() => inputRef.current?.click()} disabled={busy}>
            <Upload size={14} />
            {busy ? L('Ανάγνωση…', 'Parsing…') : L('Επιλογή .xlsx', 'Choose .xlsx')}
          </button>
          {result && (
            <button
              className="otb-btn-ghost"
              onClick={() => {
                onResult(null);
                setError(null);
                setQuery('');
              }}
              title={L('Καθαρισμός λίστας', 'Clear list')}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {!result && (
        <div
          className={`otb-dropzone${dragOver ? ' over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
        >
          <Upload size={18} />
          <span>
            {L(
              'Σύρε εδώ αρχείο Chess-Results .xlsx ή κάνε κλικ για επιλογή',
              'Drop a Chess-Results .xlsx file here or click to browse',
            )}
          </span>
        </div>
      )}

      {error && <div className="otb-inline-error">{error}</div>}

      {result && (
        <div className="otb-scout-body">
          <div className="otb-scout-file">
            <span>{result.fileName}</span>
            {result.warnings.length > 0 && <span className="otb-warn-inline">{result.warnings.join(' · ')}</span>}
          </div>

          <div className="otb-scout-stats">
            <div className="otb-stat-box">
              <span className="otb-stat-label">{L('Παίκτες', 'Players')}</span>
              <strong className="otb-stat-val">{result.stats.totalPlayers}</strong>
            </div>
            <div className="otb-stat-box">
              <span className="otb-stat-label">{L('Μ.Ο. Elo', 'Avg Elo')}</span>
              <strong className="otb-stat-val">{result.stats.avgElo ?? '—'}</strong>
            </div>
            <div className="otb-stat-box">
              <span className="otb-stat-label">{L('Μ.Ο. Top-10', 'Top-10 Avg')}</span>
              <strong className="otb-stat-val">{result.stats.top10AvgElo ?? '—'}</strong>
            </div>
            <div className="otb-stat-box">
              <span className="otb-stat-label">{L('Ομοσπονδίες', 'Federations')}</span>
              <strong className="otb-stat-val">{result.stats.federations || '—'}</strong>
            </div>
          </div>

          {titleSummary.length > 0 && (
            <div className="otb-title-pills">
              {titleSummary.map(([title, count]) => (
                <span key={title} className="otb-pill otb-pill-accent">
                  {title}: {count}
                </span>
              ))}
            </div>
          )}

          <div className="otb-scout-search">
            <Search size={14} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={L('Φίλτρο ονόματος, τίτλου, χώρας…', 'Filter player name, title, federation…')}
            />
            {query && (
              <button className="otb-clear-x" onClick={() => setQuery('')} aria-label={L('Καθαρισμός', 'Clear')}>
                <X size={13} />
              </button>
            )}
            <span className="otb-scout-count">
              {filteredPlayers.length} / {result.players.length}
            </span>
          </div>

          <div className="otb-scout-table-wrap">
            <table className="otb-table otb-scout-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{L('Τίτλος', 'Title')}</th>
                  <th>{L('Παίκτης', 'Player')}</th>
                  <th>FED</th>
                  <th className="num">Elo</th>
                  <th className="act">{L('Δράση', 'Action')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredPlayers.slice(0, 300).map((p, i) => (
                  <tr key={`${p.rank ?? i}-${p.name}-${p.fideId ?? ''}`}>
                    <td className="muted">{p.rank ?? i + 1}</td>
                    <td>{p.title ? <span className="otb-title-tag">{p.title}</span> : '—'}</td>
                    <td className="otb-player-name">{p.name}</td>
                    <td className="muted">{p.fed || '—'}</td>
                    <td className="num">{p.rating ?? '—'}</td>
                    <td className="act">
                      <button
                        className="otb-prep-btn"
                        onClick={() => handlePrep(p.name)}
                        title={L(`Προετοιμασία για ${p.name}`, `Prepare against ${p.name}`)}
                      >
                        <Target size={13} />
                        {L('Prep', 'Prep')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredPlayers.length > 300 && (
              <div className="otb-scout-more">
                {L(
                  `Εμφανίζονται οι πρώτοι 300 από ${filteredPlayers.length}. Χρησιμοποίησε την αναζήτηση για φιλτράρισμα.`,
                  `Showing first 300 of ${filteredPlayers.length}. Use search to narrow results.`,
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
