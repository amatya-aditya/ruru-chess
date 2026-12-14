/**
 * «Συντεταγμένες»: σε 30″ κάνε κλικ σε όσο περισσότερα τετράγωνα μπορείς, όπως ζητούνται (e4, b7…), σε άδεια σκακιέρα
 * χωρίς συντεταγμένες. Με τα λευκά ή τα μαύρα κάτω· το ρεκόρ κάθε πλευράς μένει στις ρυθμίσεις ui (`coordsBest`).
 */
import { useEffect, useState } from 'react';
import { randomSquare, squareName } from '../../core/chess.ts';
import type { Shape } from '../../core/game.ts';
import { Board } from '../components/Board.tsx';
import { L } from '../i18n.ts';
import { useApp } from '../store.ts';
import { useBoardSettings } from './common.tsx';
import { setUiLater } from './store.ts';

const ROUND_MS = 30_000;
const EMPTY = '8/8/8/8/8/8/8/8 w - - 0 1';
type Side = 'white' | 'black';
type Pick = Side | 'random';

interface Round {
  side: Side;
  endAt: number;
  target: number;
  next: number;
  score: number;
  misses: number;
}

export function Coordinates({ active }: { active: boolean }) {
  const bs = useBoardSettings();
  const ui = useApp((s) => (s.settings?.ui ?? {}) as Record<string, unknown>);
  const pick: Pick = ui.coordsSide === 'black' || ui.coordsSide === 'random' ? ui.coordsSide : 'white';
  const best = (ui.coordsBest ?? {}) as Partial<Record<Side, number>>;
  const [round, setRound] = useState<Round | null>(null);
  const [last, setLast] = useState<Round | null>(null);
  const [flash, setFlash] = useState<Shape | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // το ρολόι του γύρου· στο τέλος το αποτέλεσμα και, αν είναι ρεκόρ, αποθήκευση
  useEffect(() => {
    if (!round) return;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n < round.endAt) return;
      setRound(null);
      setLast(round);
      if (round.score > (best[round.side] ?? 0)) setUiLater({ coordsBest: { ...best, [round.side]: round.score } });
    }, 100);
    return () => clearInterval(t);
  }, [round, best]);

  // γύρος σε άλλη καρτέλα: σταματά χωρίς αποτέλεσμα
  useEffect(() => {
    if (!active) setRound(null);
  }, [active]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 250);
    return () => clearTimeout(t);
  }, [flash]);

  const start = () => {
    const side: Side = pick === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : pick;
    const target = randomSquare();
    setLast(null);
    setNow(Date.now());
    setRound({ side, endAt: Date.now() + ROUND_MS, target, next: randomSquare(target), score: 0, misses: 0 });
  };

  const click = (sq: number) => {
    if (!round) return;
    const ok = sq === round.target;
    setFlash({ color: ok ? 'G' : 'R', from: sq, to: sq });
    setRound(ok ? { ...round, score: round.score + 1, target: round.next, next: randomSquare(round.next) } : { ...round, misses: round.misses + 1 });
  };

  const side = round?.side ?? last?.side ?? (pick === 'black' ? 'black' : 'white');
  const left = round ? Math.max(0, Math.ceil((round.endAt - now) / 1000)) : 0;
  const sideName = (s: Side) => (s === 'white' ? L('Λευκά', 'White') : L('Μαύρα', 'Black'));

  return (
    <div className="tx coords-page">
      <div className="tx-main">
        <section className="tx-board" aria-label={L('Σκακιέρα', 'Board')}>
          <Board fen={EMPTY} orientation={side} movable="none" theme={bs.theme} pieceSet={bs.pieceSet} coordinates={false} animationMs={0} shapes={flash ? [flash] : []} onSquareClick={click} />
        </section>
        <aside className="tx-side">
          <div className="panel tx-task coords">
            {round ? (
              <>
                <div className="coords-target tnum" aria-live="polite">
                  {squareName(round.target)}
                </div>
                <div className="coords-next faint tnum">{squareName(round.next)}</div>
                <p className="tnum">{L(`Σκορ ${round.score} · ${left}″`, `Score ${round.score} · ${left}s`)}</p>
              </>
            ) : (
              <>
                <h3>{L('Συντεταγμένες', 'Coordinates')}</h3>
                <p className="faint small">{L('Κάνε κλικ στο τετράγωνο που ζητείται. Όσα περισσότερα σε 30 δευτερόλεπτα.', 'Click the square that is asked. As many as you can in 30 seconds.')}</p>
                <div className="kb-sgc" role="group" aria-label={L('Πλευρά', 'Side')}>
                  {(['white', 'random', 'black'] as const).map((p) => (
                    <button key={p} type="button" aria-pressed={pick === p} onClick={() => setUiLater({ coordsSide: p })}>
                      {p === 'random' ? L('Τυχαία', 'Random') : sideName(p)}
                    </button>
                  ))}
                </div>
                {last && (
                  <p className="tnum">
                    {L(`Σκορ ${last.score} με τα ${sideName(last.side).toLowerCase()} (${last.misses} ${last.misses === 1 ? 'λάθος' : 'λάθη'})`, `Score ${last.score} as ${sideName(last.side)} (${last.misses} ${last.misses === 1 ? 'miss' : 'misses'})`)}
                    {last.score > 0 && last.score >= (best[last.side] ?? 0) ? L(' · ρεκόρ!', ' · best!') : ''}
                  </p>
                )}
                <p className="faint small tnum">
                  {L('Ρεκόρ', 'Best')}: {sideName('white')} {best.white ?? 0} · {sideName('black')} {best.black ?? 0}
                </p>
                <button type="button" className="btn btn-primary" onClick={start}>
                  {L('Ξεκίνα', 'Start')}
                </button>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
