/**
 * Οι κινήσεις της κύριας γραμμής σε πίνακα (εναλλακτικά της παρτιτούρας): ανά γύρο η κίνηση του λευκού και του μαύρου, με
 * το σύμβολο της ανάλυσης, την ακρίβεια, την αξιολόγηση και τον χρόνο που ξόδεψε ο παίκτης (με μπάρα). Κλικ: πάει στην κίνηση.
 * Οι βαριάντες δεν φαίνονται εδώ (μένουν στην παρτιτούρα).
 */
import { Fragment, useEffect, useRef } from 'react';
import { moveTimes } from '../../core/moveTimes.ts';
import { NAG_QUALITY, nagSymbol, qualityNag } from '../../core/nag.ts';
import type { GameEval, GameReview } from '../../core/review.ts';
import { evalText } from '../annotate.ts';
import type { GameController } from '../gameModel.ts';
import { L } from '../i18n.ts';
import { displaySan, type NotationStyle } from './Notation.tsx';
import { CLASS_INFO } from './ReviewPanel.tsx';

const fmtTime = (s: number) => (s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);

export function MovesTable({ ctrl, style, review, evals }: { ctrl: GameController; style: NotationStyle; review: GameReview | null; evals: Array<GameEval | null> | null }) {
  const main = ctrl.game.mainline();
  const times = moveTimes(main);
  const maxTime = Math.max(1, ...times.map((t) => t ?? 0));
  const cur = useRef<HTMLButtonElement>(null);
  // σώμα σε άγκιστρα: το scrollIntoView στο Electron επιστρέφει Promise, που το React θα καλούσε ως cleanup (λευκή οθόνη)
  useEffect(() => {
    cur.current?.scrollIntoView({ block: 'nearest' });
  }, [ctrl.node]);
  if (!main.length) return <p className="faint small mt-pad">{L('Δεν υπάρχουν κινήσεις ακόμη.', 'No moves yet.')}</p>;

  const white0 = ctrl.game.startTurn === 0;
  const cell = (i: number) => {
    const n = main[i];
    if (!n) return <div className="mt-cell" />;
    const m = review?.moves[i];
    // το σύμβολο της ανάλυσης· χωρίς ανάλυση, το !/?/!! κ.λπ. της ίδιας της παρτίδας
    const nag = qualityNag(n.nags);
    const info = m?.cls ? CLASS_INFO[m.cls] : nag ? { sym: nagSymbol(nag), q: NAG_QUALITY[nag], el: '', en: '' } : null;
    const ev = evals?.[i + 1];
    const evTxt = ev ? evalText(ev) : n.evalText;
    const t = times[i];
    const on = ctrl.node === n;
    return (
      <button
        ref={on ? cur : undefined}
        type="button"
        className={`mt-cell${on ? ' on' : ''}`}
        onClick={() => ctrl.goTo(n)}
        style={info ? ({ '--qc': `var(--q-${info.q}, var(--text-2))` } as React.CSSProperties) : undefined}
      >
        <span className={`mt-san${info?.sym ? ' q' : ''}`}>{displaySan(n.san, style)}</span>
        <span className="mt-sym" title={info?.en ? L(info.el, info.en) : undefined}>
          {info?.sym}
        </span>
        <span className="mt-acc tnum">{m?.accuracy != null ? `${Math.round(m.accuracy)}%` : ''}</span>
        <span className="mt-ev tnum">{evTxt}</span>
        <span className="mt-time tnum">
          {t !== null && (
            <>
              {fmtTime(t)}
              <i style={{ width: `${(t / maxTime) * 100}%` }} />
            </>
          )}
        </span>
      </button>
    );
  };

  // γύροι: [λευκός, μαύρος]· όταν ξεκινά ο μαύρος, ο 1ος γύρος έχει μόνο μαύρο
  const rows: Array<[number, number]> = [];
  for (let i = white0 ? 0 : -1; i < main.length; i += 2) rows.push([i, i + 1]);
  return (
    <div className="moves-table" role="table" aria-label={L('Κινήσεις', 'Moves')}>
      {rows.map(([w, b], r) => (
        <Fragment key={r}>
          <div className="mt-no tnum">{ctrl.game.startFullmove + r}</div>
          {w < 0 ? <div className="mt-cell" /> : cell(w)}
          {cell(b)}
        </Fragment>
      ))}
    </div>
  );
}
