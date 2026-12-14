/**
 * Κουμπί «Συγχρονισμός Lichess / Chess.com» της βάσης «Οι παρτίδες μου» (γραμμή εργαλείων της βάσης, κάρτα στη Βιβλιοθήκη).
 * Η κατάσταση με τελεία: πορτοκαλί όσο συγχρονίζει, πράσινη όταν έχει συγχρονίσει, κόκκινη σε σφάλμα. `icon`: μόνο εικονίδιο.
 */
import { RefreshCw } from 'lucide-react';
import { L } from '../i18n.ts';
import { ago } from '../windows/LibraryPreview.tsx';
import { syncLabel, useMyGamesSync } from '../mygamesSync.ts';

export function MyGamesSyncButton({ className, short = false, icon = false }: { className?: string; short?: boolean; icon?: boolean }) {
  const { status, busy, left, sync } = useMyGamesSync();
  const state = busy ? 'syncing' : status?.error ? 'error' : status?.on && status.at ? 'ok' : '';
  const stateText =
    state === 'syncing'
      ? L('Συγχρονισμός…', 'Syncing…')
      : state === 'error'
        ? L(`Σφάλμα συγχρονισμού (${status!.error})`, `Sync error (${status!.error})`)
        : state === 'ok'
          ? L(`Συγχρονίστηκε ${ago(status!.at!, Date.now())}`, `Synced ${ago(status!.at!, Date.now())}`)
          : '';
  const action =
    status && !status.on
      ? L('Ρύθμισε τα username σου (Ρυθμίσεις → «Οι παρτίδες μου»)', 'Set your usernames (Settings → “My games”)')
      : left > 0
        ? L(`Ξανά σε ${left}″ (έως μία φορά το λεπτό, για τα όρια του Lichess / Chess.com)`, `Again in ${left}s (up to once a minute, for Lichess / Chess.com limits)`)
        : L('Φέρε τώρα τις νέες παρτίδες σου από Lichess και Chess.com', 'Fetch your new games from Lichess and Chess.com now');
  const title = stateText ? `${stateText}. ${action}` : action;
  return (
    <button
      type="button"
      className={`mg-sync${icon ? ' icon-btn' : ''}${className ? ` ${className}` : ''}`}
      aria-label={icon ? title : undefined}
      disabled={busy || left > 0}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        sync();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <RefreshCw size={15} aria-hidden />
      {state && <span className={`mg-dot ${state}`} aria-hidden />}
      {!icon && <span className={left > 0 ? 'mg-left' : undefined}>{syncLabel(left, short)}</span>}
    </button>
  );
}
