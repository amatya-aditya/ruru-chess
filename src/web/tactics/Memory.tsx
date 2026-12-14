/**
 * «Μνήμη»: μια τυχαία θέση φαίνεται για λίγα δευτερόλεπτα· μετά την ξαναστήνεις από μνήμης (διάλεξε κομμάτι, κλικ στο
 * τετράγωνο· δεξί κλικ ή κλικ χωρίς κομμάτι: σβήσιμο) και ο έλεγχος δείχνει πράσινα τα σωστά, κόκκινα τα λάθος.
 * Στις ρυθμίσεις ui: `memory` (κομμάτια, δευτερόλεπτα, πλευρά) και `memoryBest` (ρεκόρ ανά αριθμό κομματιών).
 */
import { useEffect, useState } from 'react';
import { BISHOP, BLACK_BIT, KING, KNIGHT, PAWN, QUEEN, ROOK } from '../../core/chess.ts';
import { memoryPosition, scoreRecall, squaresFen, type Squares } from '../../core/memory.ts';
import { Board, pieceUrl } from '../components/Board.tsx';
import { L } from '../i18n.ts';
import { useApp } from '../store.ts';
import { useBoardSettings } from './common.tsx';
import { setUiLater } from './store.ts';

const EMPTY = '8/8/8/8/8/8/8/8 w - - 0 1';
const PALETTE = [KING, QUEEN, ROOK, BISHOP, KNIGHT, PAWN];
const LEVELS: Array<[string, string, number, number]> = [
  ['Εύκολο', 'Easy', 4, 8],
  ['Μέτριο', 'Medium', 6, 6],
  ['Δύσκολο', 'Hard', 8, 5],
  ['Ειδικός', 'Expert', 12, 4],
];
type Side = 'white' | 'black';
interface Cfg {
  pieces: number;
  seconds: number;
  side: Side | 'random';
}
const DEFAULTS: Cfg = { pieces: 4, seconds: 8, side: 'white' };
type Phase = 'idle' | 'memorize' | 'recall' | 'result';

export function Memory({ active }: { active: boolean }) {
  const bs = useBoardSettings();
  const ui = useApp((s) => (s.settings?.ui ?? {}) as Record<string, unknown>);
  const cfg: Cfg = { ...DEFAULTS, ...(ui.memory as Partial<Cfg> | undefined) };
  const set = (patch: Partial<Cfg>) => setUiLater({ memory: { ...cfg, ...patch } });
  const bests = (ui.memoryBest ?? {}) as Record<string, number>;
  const best = bests[cfg.pieces] ?? 0;

  const [phase, setPhase] = useState<Phase>('idle');
  const [side, setSide] = useState<Side>('white');
  const [target, setTarget] = useState<Squares>(new Map());
  const [placed, setPlaced] = useState<Squares>(new Map());
  const [brush, setBrush] = useState(KING);
  const [left, setLeft] = useState(0);
  const [result, setResult] = useState<ReturnType<typeof scoreRecall> | null>(null);

  const start = () => {
    setTarget(memoryPosition(cfg.pieces));
    setPlaced(new Map());
    setResult(null);
    setSide(cfg.side === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : cfg.side);
    setLeft(cfg.seconds);
    setPhase('memorize');
  };

  // αντίστροφη μέτρηση· σε άλλη καρτέλα παγώνει
  useEffect(() => {
    if (phase !== 'memorize' || !active) return;
    if (left <= 0) {
      setPhase('recall');
      return;
    }
    const id = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [phase, left, active]);

  const place = (sq: number, button: number) =>
    setPlaced((prev) => {
      const next = new Map(prev);
      if (button === 2 || !brush || next.get(sq) === brush) next.delete(sq);
      else next.set(sq, brush);
      return next;
    });

  const check = () => {
    const r = scoreRecall(target, placed);
    setResult(r);
    if (r.correct > best) setUiLater({ memoryBest: { ...bests, [cfg.pieces]: r.correct } });
    setPhase('result');
  };

  const fen = phase === 'recall' ? squaresFen(placed) : phase === 'idle' ? EMPTY : squaresFen(target);
  const shapes = result ? [...result.right.map((sq) => ({ color: 'G', from: sq, to: sq })), ...result.wrong.map((sq) => ({ color: 'R', from: sq, to: sq }))] : [];
  const level = LEVELS.find(([, , p, s]) => p === cfg.pieces && s === cfg.seconds);

  const slider = (label: string, value: string, min: number, max: number, cur: number, onPick: (v: number) => void) => (
    <label className="coords-row">
      <span className="small faint">
        {label}: <b className="tnum">{value}</b>
      </span>
      <input type="range" min={min} max={max} value={cur} onChange={(e) => onPick(Number(e.target.value))} />
    </label>
  );

  return (
    <div className="tx coords-page">
      <div className="tx-main">
        <section className="tx-board" aria-label={L('Σκακιέρα', 'Board')}>
          <Board
            fen={fen}
            orientation={phase === 'idle' ? (cfg.side === 'black' ? 'black' : 'white') : side}
            movable="none"
            theme={bs.theme}
            pieceSet={bs.pieceSet}
            coordinates={bs.coordinates}
            animationMs={0}
            shapes={shapes}
            onSquareClick={phase === 'recall' ? place : undefined}
          />
        </section>
        <aside className="tx-side">
          <div className="panel tx-task coords">
            {phase === 'idle' && (
              <>
                <h3>{L('Μνήμη', 'Memory')}</h3>
                <p className="small faint">{L('Μια θέση φαίνεται για λίγο· μετά την ξαναστήνεις από μνήμης.', 'A position shows for a moment; then you set it up again from memory.')}</p>
                <div className="coords-row">
                  <span className="small faint">{L('Επίπεδο', 'Level')}</span>
                  <div className="kb-sgc" role="group" aria-label={L('Επίπεδο', 'Level')}>
                    {LEVELS.map(([el, en, pieces, seconds]) => (
                      <button key={en} type="button" aria-pressed={level?.[1] === en} onClick={() => set({ pieces, seconds })}>
                        {L(el, en)}
                      </button>
                    ))}
                  </div>
                </div>
                {slider(L('Κομμάτια', 'Pieces'), String(cfg.pieces), 2, 16, cfg.pieces, (pieces) => set({ pieces }))}
                {slider(L('Χρόνος', 'Time'), `${cfg.seconds}″`, 2, 20, cfg.seconds, (seconds) => set({ seconds }))}
                <div className="coords-row">
                  <span className="small faint">{L('Πλευρά', 'Side')}</span>
                  <div className="kb-sgc" role="group" aria-label={L('Πλευρά', 'Side')}>
                    {(
                      [
                        ['white', L('Λευκά', 'White')],
                        ['black', L('Μαύρα', 'Black')],
                        ['random', L('Τυχαία', 'Random')],
                      ] as const
                    ).map(([v, text]) => (
                      <button key={v} type="button" aria-pressed={cfg.side === v} onClick={() => set({ side: v })}>
                        {text}
                      </button>
                    ))}
                  </div>
                </div>
                <button type="button" className="btn btn-primary" onClick={start}>
                  {L('Έναρξη', 'Start')}
                </button>
                <p className="small faint tnum">{L(`Ρεκόρ με ${cfg.pieces} κομμάτια: ${best}`, `Best with ${cfg.pieces} pieces: ${best}`)}</p>
              </>
            )}
            {phase === 'memorize' && (
              <>
                <h3>{L('Απομνημόνευσε', 'Memorize')}</h3>
                <div className="coords-target tnum" aria-live="polite">
                  {left}″
                </div>
                <button type="button" className="btn btn-secondary" onClick={() => setPhase('recall')}>
                  {L('Έτοιμος', 'Ready')}
                </button>
              </>
            )}
            {phase === 'recall' && (
              <>
                <h3>{L('Ξαναστήσε τη θέση', 'Set up the position')}</h3>
                <div className="palette">
                  {[0, BLACK_BIT].map((color) => (
                    <div key={color} className="palette-row">
                      {PALETTE.map((t) => (
                        <button key={t | color} type="button" className={brush === (t | color) ? 'on' : ''} aria-pressed={brush === (t | color)} onClick={() => setBrush(t | color)}>
                          <img src={pieceUrl(bs.pieceSet ?? 'cburnett', t | color)} alt="" />
                        </button>
                      ))}
                    </div>
                  ))}
                  <button type="button" className={brush === 0 ? 'on wide' : 'wide'} onClick={() => setBrush(0)}>
                    {L('Γόμα', 'Eraser')}
                  </button>
                </div>
                <p className="small faint">{L('Κλικ: τοποθέτηση · δεξί κλικ: αφαίρεση', 'Click: place · right click: remove')}</p>
                <div className="memory-actions">
                  <button type="button" className="btn btn-secondary" onClick={() => setPlaced(new Map())}>
                    {L('Καθάρισμα', 'Clear')}
                  </button>
                  <button type="button" className="btn btn-primary" onClick={check}>
                    {L('Έλεγχος', 'Check')}
                  </button>
                </div>
              </>
            )}
            {phase === 'result' && result && (
              <>
                <h3 className="tnum">{L(`Σκορ ${result.correct} / ${target.size}`, `Score ${result.correct} / ${target.size}`)}</h3>
                <p className="small faint">
                  {result.correct === target.size
                    ? L('Τέλεια!', 'Perfect!')
                    : L('Πράσινα τα σωστά, κόκκινα όσα έλειπαν ή ήταν λάθος. Η σκακιέρα δείχνει τη σωστή θέση.', 'Green are right, red were missing or wrong. The board shows the real position.')}
                </p>
                <div className="memory-actions">
                  <button type="button" className="btn btn-secondary" onClick={() => setPhase('idle')}>
                    {L('Ρυθμίσεις', 'Settings')}
                  </button>
                  <button type="button" className="btn btn-primary" onClick={start}>
                    {L('Ξανά', 'Again')}
                  </button>
                </div>
                <p className="small faint tnum">{L(`Ρεκόρ με ${cfg.pieces} κομμάτια: ${Math.max(best, result.correct)}`, `Best with ${cfg.pieces} pieces: ${Math.max(best, result.correct)}`)}</p>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
