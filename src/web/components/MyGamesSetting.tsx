/**
 * "My Games" setting, inline account dialog, and past-games history import dialog:
 * automatically imports user games from Lichess / Chess.com into the "My Games" database
 * (the server polls every `every` minutes, default 10, see src/server/mygames.ts). null = disabled.
 */
import { useEffect, useState } from 'react';
import { History, RefreshCw, Square } from 'lucide-react';
import { cleanSiteUser } from '../../core/social.ts';
import { api } from '../api.ts';
import { L } from '../i18n.ts';
import { MYGAMES_SETTING_ID, syncLabel, useMyGamesSync, type MyGamesStatus } from '../mygamesSync.ts';
import { useSocial } from '../social/social.ts';
import { reportError, useApp } from '../store.ts';
import { loadLichess, useLichess } from '../watch/account.ts';
import { Dialog } from './ui.tsx';

export type MyGames = { lichess?: string; chesscom?: string; every?: number } | null;

/** Comma-separated usernames (several accounts per site), each cleaned (profile URL → name); null if any is invalid. */
const cleanUsers = (s: string): string | null => {
  const out = s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => cleanSiteUser(x));
  return out.every(Boolean) ? out.join(', ') : null;
};

const fmtSyncTime = (t: number) => new Date(t).toLocaleTimeString(L('el-GR', 'en-GB'), { hour: '2-digit', minute: '2-digit' });

type HistoryPreset = '1' | '3' | '6' | '12' | 'custom' | 'all';

/** Dialog for selecting how far back to import past Lichess / Chess.com games, with live progress and Stop. */
export function MyGamesHistoryDialog({
  status,
  onStart,
  onStop,
  onClose,
}: {
  status: MyGamesStatus | null;
  onStart: (months: number | null) => void;
  onStop: () => void;
  onClose: () => void;
}) {
  const [preset, setPreset] = useState<HistoryPreset>('3');
  const [customMonths, setCustomMonths] = useState('2');
  const busy = Boolean(status?.running);

  const clampMonths = (raw: string): number => {
    const n = Number(raw);
    return Number.isFinite(n) && n >= 1 ? Math.min(60, Math.max(1, Math.round(n))) : 1;
  };

  const selectedMonths: number | null = preset === 'all' ? null : preset === 'custom' ? clampMonths(customMonths) : Number(preset);

  const presets: Array<{ id: HistoryPreset; label: string }> = [
    { id: '1', label: L('1 μήνας', '1 month') },
    { id: '3', label: L('3 μήνες', '3 months') },
    { id: '6', label: L('6 μήνες', '6 months') },
    { id: '12', label: L('1 χρόνος', '1 year') },
    { id: 'custom', label: L('Προσαρμοσμένο', 'Custom') },
    { id: 'all', label: L('Όλες οι παρτίδες', 'All games') },
  ];

  return (
    <Dialog
      title={L('Εισαγωγή παλιών παρτίδων', 'Import past games')}
      onClose={onClose}
      width={440}
      footer={
        <>
          <button type="button" onClick={onClose}>
            {L('Κλείσιμο', 'Close')}
          </button>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => {
              if (preset === 'custom') setCustomMonths(String(clampMonths(customMonths)));
              onStart(selectedMonths);
            }}
          >
            {L('Έναρξη εισαγωγής', 'Start import')}
          </button>
        </>
      }
    >
      <div className="mg-dialog-form">
        <div className="mg-range-grid" role="group" aria-label={L('Εισαγωγή παλιών παρτίδων', 'Import past games')}>
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`mg-range-btn${preset === p.id ? ' on' : ''}`}
              aria-pressed={preset === p.id}
              disabled={busy}
              onClick={() => setPreset(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <label className="mg-custom-row">
            <span>{L('Προσαρμοσμένο', 'Custom')}:</span>
            <input
              type="number"
              className="input"
              min={1}
              max={60}
              value={customMonths}
              disabled={busy}
              aria-label={L('μήνες', 'months')}
              onChange={(e) => setCustomMonths(e.target.value)}
              onBlur={() => setCustomMonths(String(clampMonths(customMonths)))}
            />
            <span>{L('μήνες', 'months')}</span>
          </label>
        )}

        <p className="muted small">
          {L(
            'Όσες παρτίδες υπάρχουν ήδη στη βάση παραλείπονται αυτόματα (καμία διπλότυπη).',
            'Games already in the database are skipped automatically (no duplicates).',
          )}
        </p>

        {busy && (
          <div className="mg-history-progress">
            <span className="tnum">
              <RefreshCw size={14} className="mg-spin" aria-hidden /> {L('Εισαγωγή…', 'Importing…')} {status?.added ?? 0}
            </span>
            <button type="button" className="small-btn" onClick={onStop}>
              <Square size={12} aria-hidden />
              <span>{L('Διακοπή', 'Stop')}</span>
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function MyGamesSetting({ value, saved, onChange }: { value: MyGames | undefined; saved: MyGames | undefined; onChange: (v: MyGames) => void }) {
  const myAcc = useSocial((s) => s.myAcc);
  const lichess = useLichess((s) => (s.connected ? s.username : null));
  const hasDb = useApp((s) => s.library.some((d) => d.kind === 'mygames'));
  const { status, busy, left, sync, history, stopHistory } = useMyGamesSync();
  const [histDialog, setHistDialog] = useState(false);

  useEffect(() => {
    loadLichess();
  }, []);

  const v = value ?? null;
  // πολλοί λογαριασμοί: χωρισμένοι με κόμμα· λάθος αν κάποιος δεν είναι username
  const bad = (u?: string) => Boolean(u?.split(',').some((x) => x.trim() && !cleanSiteUser(x)));
  const field = (k: 'lichess' | 'chesscom', label: string) => (
    <label className="mygames-field">
      <span>{label}</span>
      <input className="input" value={v?.[k] ?? ''} placeholder={L('username (πολλοί: χωρισμένοι με κόμμα)', 'username (several: comma-separated)')} onChange={(e) => onChange({ ...v, [k]: e.target.value })} />
      {bad(v?.[k]) && <span className="mygames-bad">{L('λάθος username', 'invalid username')}</span>}
    </label>
  );

  const importingHistory = Boolean(status?.importingHistory);

  return (
    <>
      {/* full width: Settings lays out boxes in pairs (form-grid) */}
      <label className="check wide" id={MYGAMES_SETTING_ID}>
        <input
          type="checkbox"
          checked={v !== null}
          onChange={(e) => {
            const li = myAcc?.lichess ?? (lichess && lichess !== '?' ? lichess : '');
            onChange(e.target.checked ? { lichess: li, chesscom: myAcc?.chesscom ?? '' } : null);
          }}
        />
        {L('Οι παρτίδες μου από Lichess και Chess.com αυτόματα στη βάση «Οι παρτίδες μου»', 'My games from Lichess and Chess.com automatically in the “My games” database')}
      </label>
      {v !== null && (
        <div className="mygames-set">
          {field('lichess', 'Lichess')}
          {field('chesscom', 'Chess.com')}
          <label className="mygames-field">
            <span>{L('Αυτόματα κάθε', 'Auto-sync every')}</span>
            <input
              className="input"
              type="number"
              min={1}
              max={1440}
              list="mygames-every"
              style={{ width: 90 }}
              value={v?.every ?? 10}
              onChange={(e) => onChange({ ...v, every: e.target.value === '' ? undefined : Math.max(1, Math.min(1440, Math.round(Number(e.target.value)))) })}
            />
            <datalist id="mygames-every">
              {[1, 2, 5, 10, 15, 30, 60].map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <span>{L('λεπτά', 'minutes')}</span>
          </label>
          {!hasDb && (
            <p className="faint small">
              {L('Με την αποθήκευση θα ξαναδημιουργηθεί η βάση «Οι παρτίδες μου» στη Βιβλιοθήκη.', 'Saving will recreate the "My Games" database in the Library.')}
            </p>
          )}
          <p className="faint small">
            {L(
              'Ελέγχει αυτόματα στο διάστημα που ορίζεις όσο τρέχει το Ruru· το κουμπί «Συγχρονισμός» (και στη βάση) φέρνει αμέσως τις νέες, όποτε θέλεις. Την πρώτη φορά φέρνει όσες έπαιξες τις τελευταίες 24 ώρες, μετά μόνο τις καινούργιες· από το «Εισαγωγή ιστορικού…» διαλέγεις περίοδο για παλιές παρτίδες (όσες υπάρχουν ήδη παραλείπονται). Πολλοί λογαριασμοί στο ίδιο site: χωρισμένοι με κόμμα. Μόνο κλασικό σκάκι (όχι Chess960 ή παραλλαγές).',
              'Checks automatically at the interval you set while Ruru runs; the “Sync” button (also in the database) fetches new games right away, whenever you like. The first time it brings the games of the last 24 hours, then only new ones; from “Import history…” you can pick a period for older games (existing ones are skipped). Several accounts on one site: separate them with commas. Standard chess only (no Chess960 or variants).',
            )}
          </p>
          {status?.on && JSON.stringify(saved ?? null) === JSON.stringify(v) && (
            <p className="small mygames-status">
              {status.at
                ? L(`Τελευταίος έλεγχος ${fmtSyncTime(status.at)}: ${status.added} νέες (σύνολο ${status.total}).`, `Last check ${fmtSyncTime(status.at)}: ${status.added} new (total ${status.total}).`)
                : L('Ο πρώτος έλεγχος γίνεται σε λίγα δευτερόλεπτα.', 'The first check runs in a few seconds.')}
              {status.error && <span className="mygames-bad"> {L(`Σφάλμα (${status.error}): θα ξαναδοκιμάσει.`, `Error (${status.error}): will retry.`)}</span>}{' '}
              <button
                type="button"
                className="small-btn mg-sync"
                disabled={busy || left > 0}
                onClick={sync}
                title={left > 0 ? L('Μόλις έγινε συγχρονισμός· ξανά σε λίγα δευτερόλεπτα', 'Just synced; again in a few seconds') : undefined}
              >
                <RefreshCw size={14} className={busy ? 'mg-spin' : undefined} aria-hidden />
                <span>{syncLabel(left)}</span>
              </button>{' '}
              <button
                type="button"
                className="small-btn mg-sync"
                onClick={() => setHistDialog(true)}
                title={L('Εισαγωγή παλιών παρτίδων', 'Import past games')}
              >
                <History size={14} aria-hidden />
                <span>{importingHistory ? `${L('Εισαγωγή…', 'Importing…')} ${status.added}` : L('Εισαγωγή ιστορικού…', 'Import history…')}</span>
              </button>
              {importingHistory && (
                <>
                  {' '}
                  <button type="button" className="small-btn mg-sync" onClick={stopHistory}>
                    <Square size={12} aria-hidden />
                    <span>{L('Διακοπή', 'Stop')}</span>
                  </button>
                </>
              )}
            </p>
          )}
        </div>
      )}
      {histDialog && <MyGamesHistoryDialog status={status} onStart={history} onStop={stopHistory} onClose={() => setHistDialog(false)} />}
    </>
  );
}

/** Inline Lichess / Chess.com account setup dialog opened directly inside the "My Games" database. */
export function MyGamesDialog({
  status,
  onClose,
  onSyncNow,
  onHistory,
  onStopHistory,
}: {
  status: MyGamesStatus | null;
  onClose: () => void;
  onSyncNow: () => void;
  onHistory?: (months: number | null) => void;
  onStopHistory?: () => void;
}) {
  const saved = useApp((s) => s.settings?.myGames ?? null);
  const hasDb = useApp((s) => s.library.some((d) => d.kind === 'mygames'));
  const myAcc = useSocial((s) => s.myAcc);
  const lichessConn = useLichess((s) => (s.connected ? s.username : null));
  const [lichess, setLichess] = useState(() => saved?.lichess ?? (!saved?.chesscom ? (myAcc?.lichess ?? (lichessConn && lichessConn !== '?' ? lichessConn : '')) : ''));
  const [chesscom, setChesscom] = useState(() => saved?.chesscom ?? (!saved?.lichess ? (myAcc?.chesscom ?? '') : ''));
  const [saving, setSaving] = useState(false);
  const [histDialog, setHistDialog] = useState(false);

  useEffect(() => {
    loadLichess();
  }, []);

  // if Lichess account finishes loading while both inputs are still empty and nothing was saved, prefill it
  useEffect(() => {
    if (saved?.lichess || saved?.chesscom) return;
    if (!lichess && !chesscom && lichessConn && lichessConn !== '?') setLichess(lichessConn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lichessConn]);

  const badLi = Boolean(lichess.trim()) && cleanUsers(lichess) === null;
  const badCc = Boolean(chesscom.trim()) && cleanUsers(chesscom) === null;
  const invalid = badLi || badCc;
  const cleanLi = cleanUsers(lichess) || null;
  const cleanCc = cleanUsers(chesscom) || null;
  const hasSaved = Boolean(saved?.lichess || saved?.chesscom);
  const unchanged = (cleanLi ?? '') === (saved?.lichess ?? '') && (cleanCc ?? '') === (saved?.chesscom ?? '') && !invalid;
  const importingHistory = Boolean(status?.importingHistory);
  const willDisable = !cleanLi && !cleanCc && hasSaved;

  const saveAndSync = async () => {
    if (invalid || saving) return;
    setSaving(true);
    try {
      const next: MyGames =
        cleanLi || cleanCc ? { ...(cleanLi ? { lichess: cleanLi } : {}), ...(cleanCc ? { chesscom: cleanCc } : {}), ...(saved?.every ? { every: saved.every } : {}) } : null;
      await api.put('/api/settings', { myGames: next });
      await useApp.getState().loadSettings();
      await useApp.getState().refreshLibrary();
      onClose();
      if (next) onSyncNow();
      else useApp.getState().toast(L('Ο συγχρονισμός Lichess / Chess.com απενεργοποιήθηκε.', 'Lichess / Chess.com sync disabled.'));
    } catch (e) {
      reportError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog
        title={L('Λογαριασμοί Lichess / Chess.com', 'Lichess / Chess.com accounts')}
        onClose={onClose}
        width={440}
        footer={
          <>
            {hasSaved && hasDb && unchanged && onHistory && (
              <button
                type="button"
                className="small-btn mg-sync"
                style={{ marginRight: 'auto' }}
                onClick={() => setHistDialog(true)}
                title={L('Εισαγωγή παλιών παρτίδων', 'Import past games')}
              >
                <History size={14} aria-hidden />
                <span>{importingHistory ? `${L('Εισαγωγή…', 'Importing…')} ${status?.added ?? 0}` : L('Εισαγωγή ιστορικού…', 'Import history…')}</span>
              </button>
            )}
            <button type="button" onClick={onClose}>
              {L('Άκυρο', 'Cancel')}
            </button>
            <button type="button" className="primary" disabled={invalid || saving} onClick={() => void saveAndSync()}>
              {willDisable ? L('Αποθήκευση', 'Save') : L('Αποθήκευση & Συγχρονισμός', 'Save & Sync')}
            </button>
          </>
        }
      >
        <div className="mg-dialog-form">
          <label className="mygames-field">
            <span>Lichess</span>
            <input className="input" value={lichess} placeholder="username" autoFocus onChange={(e) => setLichess(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void saveAndSync()} />
            {badLi && <span className="mygames-bad">{L('λάθος username', 'invalid username')}</span>}
          </label>
          <label className="mygames-field">
            <span>Chess.com</span>
            <input className="input" value={chesscom} placeholder="username" onChange={(e) => setChesscom(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void saveAndSync()} />
            {badCc && <span className="mygames-bad">{L('λάθος username', 'invalid username')}</span>}
          </label>
          {!hasDb && (
            <p className="muted small">
              {L('Με την αποθήκευση θα ξαναδημιουργηθεί η βάση «Οι παρτίδες μου» στη Βιβλιοθήκη.', 'Saving will recreate the "My Games" database in the Library.')}
            </p>
          )}
          <p className="muted small">
            {L(
              'Φέρνει αυτόματα τις νέες παρτίδες σου (κλασικό σκάκι) σε αυτή τη βάση. Την πρώτη φορά φέρνει τις τελευταίες 24 ώρες. Άδειασε και τα δύο πεδία για απενεργοποίηση.',
              'Automatically imports your new standard chess games into this database. The first run brings the last 24 hours. Leave both fields empty to disable.',
            )}
          </p>
          {status && (status.at || status.error) && (
            <p className="small mg-dialog-status">
              {status.at && L(`Τελευταίος έλεγχος ${fmtSyncTime(status.at)}: ${status.added} νέες (σύνολο ${status.total}).`, `Last check ${fmtSyncTime(status.at)}: ${status.added} new (total ${status.total}).`)}
              {status.error && <span className="mygames-bad"> {L(`Σφάλμα (${status.error}).`, `Error (${status.error}).`)}</span>}
            </p>
          )}
        </div>
      </Dialog>
      {histDialog && onHistory && (
        <MyGamesHistoryDialog
          status={status}
          onStart={onHistory}
          onStop={onStopHistory ?? (() => {})}
          onClose={() => setHistDialog(false)}
        />
      )}
    </>
  );
}
