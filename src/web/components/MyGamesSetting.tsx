/**
 * Ρύθμιση «Οι παρτίδες μου»: οι παρτίδες του χρήστη από Lichess / Chess.com μπαίνουν μόνες τους στη βάση
 * «Οι παρτίδες μου» (ο server ελέγχει κάθε `every` λεπτά, βλ. src/server/mygames.ts). null = κλειστή.
 */
import { useEffect } from 'react';
import { History, RefreshCw } from 'lucide-react';
import { cleanSiteUser } from '../../core/social.ts';
import { L } from '../i18n.ts';
import { MYGAMES_SETTING_ID, syncLabel, useMyGamesSync } from '../mygamesSync.ts';
import { useSocial } from '../social/social.ts';
import { loadLichess, useLichess } from '../watch/account.ts';

export type MyGames = { lichess?: string; chesscom?: string; every?: number } | null;

export function MyGamesSetting({ value, saved, onChange }: { value: MyGames | undefined; saved: MyGames | undefined; onChange: (v: MyGames) => void }) {
  const myAcc = useSocial((s) => s.myAcc);
  const lichess = useLichess((s) => (s.connected ? s.username : null));
  const { status, busy, left, sync, history } = useMyGamesSync();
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
  const time = (t: number) => new Date(t).toLocaleTimeString(L('el-GR', 'en-GB'), { hour: '2-digit', minute: '2-digit' });

  return (
    <>
      {/* σε όλο το πλάτος: οι Ρυθμίσεις βάζουν τα κουτάκια ανά δύο (form-grid) */}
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
          <p className="faint small">
            {L(
              'Ελέγχει αυτόματα στο διάστημα που ορίζεις όσο τρέχει το Ruru· το κουμπί «Συγχρονισμός» (και στη βάση) φέρνει αμέσως τις νέες, όποτε θέλεις. Την πρώτη φορά φέρνει όσες έπαιξες τις τελευταίες 24 ώρες, μετά μόνο τις καινούργιες· το «Όλο το ιστορικό» φέρνει και όλες τις παλιές (όσες υπάρχουν ήδη δεν ξαναμπαίνουν). Πολλοί λογαριασμοί στο ίδιο site: χωρισμένοι με κόμμα. Μόνο κλασικό σκάκι (όχι Chess960 ή παραλλαγές).',
              'Checks automatically at the interval you set while Ruru runs; the “Sync” button (also in the database) fetches new games right away, whenever you like. The first time it brings the games of the last 24 hours, then only new ones; “Import all history” also brings all your older games (games already there are skipped). Several accounts on one site: separate them with commas. Standard chess only (no Chess960 or variants).',
            )}
          </p>
          {status?.on && JSON.stringify(saved ?? null) === JSON.stringify(v) && (
            <p className="small mygames-status">
              {status.at
                ? L(`Τελευταίος έλεγχος ${time(status.at)}: ${status.added} νέες (σύνολο ${status.total}).`, `Last check ${time(status.at)}: ${status.added} new (total ${status.total}).`)
                : L('Ο πρώτος έλεγχος γίνεται σε λίγα δευτερόλεπτα.', 'The first check runs in a few seconds.')}
              {status.error && <span className="mygames-bad"> {L(`Σφάλμα (${status.error}): θα ξαναδοκιμάσει.`, `Error (${status.error}): will retry.`)}</span>}{' '}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy || left > 0}
                onClick={sync}
                title={left > 0 ? L('Μόλις έγινε συγχρονισμός· ξανά σε λίγα δευτερόλεπτα', 'Just synced; again in a few seconds') : undefined}
              >
                <RefreshCw className={`ic ic-sm${busy ? ' spin' : ''}`} aria-hidden />
                {syncLabel(left)}
              </button>{' '}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={history}
                title={L('Όλες οι παλιές παρτίδες σου· με πολλές παρτίδες κρατά μερικά λεπτά', 'All your older games; with many games it takes a few minutes')}
              >
                <History className="ic ic-sm" aria-hidden />
                {busy ? L(`Εισαγωγή… ${status.added}`, `Importing… ${status.added}`) : L('Όλο το ιστορικό', 'Import all history')}
              </button>
            </p>
          )}
        </div>
      )}
    </>
  );
}
