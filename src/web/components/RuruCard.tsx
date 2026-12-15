/**
 * Ruru card (owl): pops up over the board once full review finishes, showing the summary, accuracies,
 * and key badges. Close / × closes the card staying where you are; "See details" closes it and switches
 * to the Coach view without jumping away from the current move. "Don't show again" persists to settings.ui
 * (`ruruCard: false`) - "What does Ruru say?" in the panel always reopens it.
 */
import { useState } from 'react';
import { X } from 'lucide-react';
import type { GameReview, MoveClass } from '../../core/review.ts';
import { L, language } from '../i18n.ts';
import { reportError, useApp } from '../store.ts';

const SYMBOLS: Array<{ cls: MoveClass; sym: string; q: string; el: string; en: string }> = [
  { cls: 'brilliant', sym: '!!', q: 'brilliant', el: 'εξαιρετική', en: 'brilliant' },
  { cls: 'great', sym: '□', q: 'only', el: 'μοναδική', en: 'only move' },
  { cls: 'inaccuracy', sym: '?!', q: 'dubious', el: 'ανακρίβεια', en: 'inaccuracy' },
  { cls: 'mistake', sym: '?', q: 'mistake', el: 'λάθος', en: 'mistake' },
  { cls: 'blunder', sym: '??', q: 'blunder', el: 'σοβαρό λάθος', en: 'blunder' },
  { cls: 'missed', sym: '', q: 'missed', el: 'χαμένη νίκη', en: 'missed win' },
];

export function RuruCard({ review, names, onClose, onDetails }: { review: GameReview; names: { white: string; black: string }; onClose: () => void; onDetails: () => void }) {
  const [never, setNever] = useState(false);
  const persist = () => {
    if (never) void useApp.getState().saveUi({ ruruCard: false }).catch(reportError);
  };
  const close = () => {
    persist();
    onClose();
  };
  const details = () => {
    persist();
    onDetails();
  };
  const sides = [
    { white: true, s: review.white, name: names.white || L('Λευκά', 'White') },
    { white: false, s: review.black, name: names.black || L('Μαύρα', 'Black') },
  ].filter((x) => x.s.analysed);
  const total = (c: MoveClass) => review.white.counts[c] + review.black.counts[c];
  const symbols = SYMBOLS.filter((x) => total(x.cls) > 0);
  return (
    <div className="ruru-card" role="dialog" aria-label={L('Η Ruru για την παρτίδα', 'Ruru on the game')}>
      <div className="rc-head">
        <img className="rc-owl" src="/icon.png?v=3.0.0" alt="" />
        <div className="rc-title">
          <b>{L('Η Ruru λέει', 'Ruru says')}</b>
          {review.opening && (
            <span className="rc-sub">
              {review.opening.eco} {review.opening.name}
            </span>
          )}
        </div>
        <button className="icon-btn" onClick={close} title={L('Κλείσιμο', 'Close')} aria-label={L('Κλείσιμο', 'Close')}>
          <X size={15} />
        </button>
      </div>
      <p className="rc-text">{language() === 'el' ? review.summary.el : review.summary.en}</p>
      {sides.length > 0 && (
        <div className="rc-acc">
          {sides.map((x) => (
            <div key={x.white ? 'w' : 'b'} className="rc-side">
              <span className={`rv-dot ${x.white ? 'white' : 'black'}`} />
              <span className="rc-name" title={x.name}>
                {x.name}
              </span>
              <b>{x.s.accuracy === null ? '—' : `${Math.round(x.s.accuracy)}%`}</b>
            </div>
          ))}
        </div>
      )}
      {symbols.length > 0 && (
        <div className="rc-syms">
          {symbols.map((x) => (
            <span key={x.cls} className="rc-sym" title={L(x.el, x.en)}>
              <b className={`q-${x.q}`}>{x.sym || L('Χαμ.', 'Missed')}</b> {total(x.cls)}
            </span>
          ))}
        </div>
      )}
      <div className="rc-foot">
        <label className="check">
          <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} /> {L('Μη δείχνεις ξανά', 'Don’t show again')}
        </label>
        <div className="rc-actions">
          <button className="kb-btn sm" onClick={close}>
            {L('Κλείσιμο', 'Close')}
          </button>
          <button className="kb-btn sm primary" onClick={details} autoFocus>
            {L('Δες αναλυτικά', 'See details')}
          </button>
        </div>
      </div>
    </div>
  );
}
