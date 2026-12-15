/**
 * "Sync Lichess / Chess.com" button for the "My Games" database (database toolbar, Library card).
 * Status as a dot: orange while syncing, green once synced, red on error. `icon`: icon only.
 */
import { Link2, RefreshCw } from 'lucide-react';
import { L } from '../i18n.ts';
import { ago } from '../windows/LibraryPreview.tsx';
import { syncLabel, useMyGamesSync } from '../mygamesSync.ts';
import { useApp } from '../store.ts';

export function MyGamesSyncButton({
  className,
  short = false,
  icon = false,
  prominent = false,
  onConfigure,
}: {
  className?: string;
  short?: boolean;
  icon?: boolean;
  prominent?: boolean;
  onConfigure?: () => void;
}) {
  const { status, busy, left, sync } = useMyGamesSync();
  const myGames = useApp((s) => s.settings?.myGames);
  const unconfigured = status ? !status.on : !(myGames?.lichess || myGames?.chesscom);
  const showConnect = unconfigured && Boolean(onConfigure);
  const state = busy ? 'syncing' : status?.error ? 'error' : status?.on && status.at ? 'ok' : '';
  const stateText =
    state === 'syncing'
      ? L('Συγχρονισμός…', 'Syncing…')
      : state === 'error'
        ? L(`Σφάλμα συγχρονισμού (${status!.error})`, `Sync error (${status!.error})`)
        : state === 'ok'
          ? L(`Συγχρονίστηκε ${ago(status!.at!, Date.now())}`, `Synced ${ago(status!.at!, Date.now())}`)
          : '';
  const action = unconfigured
    ? onConfigure
      ? L('Σύνδεσε τον λογαριασμό σου στο Lichess ή Chess.com', 'Connect your Lichess or Chess.com account')
      : L('Ρύθμισε τα username σου (Ρυθμίσεις → «Οι παρτίδες μου»)', 'Set your usernames (Settings → “My games”)')
    : left > 0
      ? L(`Μόλις έγινε συγχρονισμός· ξανά σε ${left}″`, `Just synced; again in ${left}s`)
      : L('Φέρε τώρα τις νέες παρτίδες σου από Lichess και Chess.com', 'Fetch your new games from Lichess and Chess.com now');
  const title = stateText ? `${stateText}. ${action}` : action;
  const label = showConnect
    ? short
      ? L('Σύνδεση λογαριασμών', 'Connect accounts')
      : L('Σύνδεση Lichess / Chess.com', 'Connect Lichess / Chess.com')
    : syncLabel(unconfigured ? 0 : left, short);
  const cls = `mg-sync${icon ? ' icon-btn' : ''}${prominent ? ' mg-sync-prominent' : ''}${className ? ` ${className}` : ''}`;
  return (
    <button
      type="button"
      className={cls}
      aria-label={icon ? title : undefined}
      disabled={busy || (!unconfigured && left > 0)}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        if (unconfigured && onConfigure) onConfigure();
        else sync();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {showConnect ? <Link2 size={15} aria-hidden /> : <RefreshCw size={15} aria-hidden />}
      {state && <span className={`mg-dot ${state}`} aria-hidden />}
      {!icon && <span className={!unconfigured && left > 0 ? 'mg-left' : undefined}>{label}</span>}
    </button>
  );
}
