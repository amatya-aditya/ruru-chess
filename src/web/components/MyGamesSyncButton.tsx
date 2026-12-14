/** Κουμπί «Συγχρονισμός Lichess / Chess.com» της βάσης «Οι παρτίδες μου» (γραμμή εργαλείων της βάσης, κάρτα στη Βιβλιοθήκη). */
import { RefreshCw } from 'lucide-react';
import { L } from '../i18n.ts';
import { syncLabel, useMyGamesSync } from '../mygamesSync.ts';

export function MyGamesSyncButton({ className, short = false }: { className?: string; short?: boolean }) {
  const { status, busy, left, sync } = useMyGamesSync();
  const title =
    status && !status.on
      ? L('Ρύθμισε τα username σου (Ρυθμίσεις → «Οι παρτίδες μου»)', 'Set your usernames (Settings → “My games”)')
      : left > 0
        ? L(`Μόλις έγινε συγχρονισμός· ξανά σε ${left}″`, `Just synced; again in ${left}s`)
        : L('Φέρε τώρα τις νέες παρτίδες σου από Lichess και Chess.com', 'Fetch your new games from Lichess and Chess.com now');
  return (
    <button
      type="button"
      className={`mg-sync${className ? ` ${className}` : ''}`}
      disabled={busy || left > 0}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        sync();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <RefreshCw size={15} className={busy ? 'mg-spin' : undefined} aria-hidden />
      <span className={left > 0 ? 'mg-left' : undefined}>{syncLabel(left, short)}</span>
    </button>
  );
}
