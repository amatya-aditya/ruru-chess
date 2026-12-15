/**
 * "Full Analysis" panel in the game window: settings and start, progress with immediate stop, accuracy by
 * side and phase, NAG counters (click → cycle through moves), critical moments with "+ Variation", mistake
 * practice, and Ruru's card. The job lives in `useFullAnalysis` (on the window) so it keeps running when the panel is closed.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, BookOpen, ChevronDown, ChevronLeft, ChevronRight, Eraser, ListChecks, MoveUpRight, Plus, Play, SkipForward, Square, Tag, Target } from 'lucide-react';
import { coachSegments } from '../../core/coach.ts';
import type { GameNode } from '../../core/game.ts';
import { ANALYSIS_PRESETS, DEEP_CHECKS, NAG_TEXT, analysisWorkers, bookPlies, parallelEngine, reviewGame, type AnalysisPreset, type GameReview, type MoveClass, type MoveReview, type Phase, type SideReview, type Sides } from '../../core/review.ts';
import { api, onServerEvent } from '../api.ts';
import { L, language } from '../i18n.ts';
import { useApp } from '../store.ts';
import { mySide } from '../mygamesSync.ts';
import type { GameController } from '../gameModel.ts';
import { addBestLine, annotateGame, clearGameAnalysis, hasGameAnalysis, type GameEval } from '../annotate.ts';
import { useEcoBook } from '../eco.ts';
import { mainlineUci } from './GameDialogs.tsx';
import { displaySan, type NotationStyle } from './Notation.tsx';
import { formatEval } from './EnginePanel.tsx';
import { Progress } from './ui.tsx';
import './review.css';

export interface AnalysisOpts {
  engineId: string;
  preset: AnalysisPreset;
  sides: Sides;
  /** [%eval] on every move */
  evals: boolean;
  /** !! ! ?! ? ?? symbols in notation */
  symbols: boolean;
  /** variation with the best continuation on ?? */
  variations: boolean;
}

export interface ReviewResult {
  /** the main line that was analyzed (see gameKey) */
  key: string;
  review: GameReview;
  evals: Array<GameEval | null>;
}

interface Job {
  id: string;
  key: string;
  done: number;
  total: number;
  pass: number;
  opts: AnalysisOpts;
  startFen: string;
  moves: string[];
  book: ReturnType<typeof bookPlies>;
}

/** Identity of the main line: if it changes, the analysis is no longer valid. */
export function gameKey(ctrl: GameController): string {
  return `${ctrl.game.root.fen}|${ctrl.game
    .mainline()
    .map((n) => n.move)
    .join(',')}`;
}

export interface FullAnalysis {
  job: Job | null;
  /** evaluations while analysis is running (for the graph), null for positions not yet analyzed */
  live: Array<GameEval | null> | null;
  result: ReviewResult | null;
  error: string | null;
  start: (o: AnalysisOpts) => Promise<void>;
  cancel: () => void;
}

/** Full game analysis for the window: server job, live evaluations, result. */
export function useFullAnalysis(ctrl: GameController, onDone: (r: ReviewResult) => void): FullAnalysis {
  const [job, setJob] = useState<Job | null>(null);
  const [live, setLive] = useState<Array<GameEval | null> | null>(null);
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const eco = useEcoBook();
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const jobRef = useRef(job);
  jobRef.current = job;

  useEffect(() => {
    if (!job) return;
    return onServerEvent('gameAnalysis', async (ev: { id: string; status: string; done: number; total: number; pass: number; error?: string; updated?: GameEval[] }) => {
      if (ev.id !== job.id || jobRef.current?.id !== job.id) return;
      if (ev.updated?.length) {
        setLive((l) => {
          const next = l ? l.slice() : Array<GameEval | null>(job.moves.length + 1).fill(null);
          for (const e of ev.updated!) next[e.ply] = e;
          return next;
        });
      }
      if (ev.status === 'running') {
        setJob((j) => (j && j.id === job.id ? { ...j, done: ev.done, total: ev.total, pass: ev.pass } : j));
        return;
      }
      if (ev.status === 'error') setError(ev.error ?? L('Σφάλμα ανάλυσης', 'Analysis error'));
      if (ev.status === 'done') {
        try {
          const full = await api.get<{ evals: Array<GameEval | null> }>(`/api/analysis/game/${job.id}`);
          if (jobRef.current?.id !== job.id) return;
          if (gameKey(ctrl) !== job.key) setError(L('Η παρτίδα άλλαξε όσο έτρεχε η ανάλυση — ξεκίνα νέα.', 'The game changed during the analysis — start a new one.'));
          else {
            const h = ctrl.game.headers;
            const { opts, startFen, moves, book } = job;
            const review = reviewGame({ startFen, moves, evals: full.evals, sides: opts.sides, bookPlies: book.plies, opening: book.opening, names: { white: h.White, black: h.Black }, me: mySide(h.White, h.Black), result: h.Result });
            if (opts.evals || opts.symbols || opts.variations) {
              annotateGame(ctrl, full.evals, review, { evals: opts.evals, symbols: opts.symbols, variations: opts.variations });
            }
            const r = { key: gameKey(ctrl), review, evals: full.evals };
            setResult(r);
            doneRef.current(r);
          }
        } catch (e) {
          setError((e as Error).message);
        }
      }
      setJob(null);
      setLive(null);
    });
  }, [job?.id, ctrl]); // eslint-disable-line react-hooks/exhaustive-deps

  // game closed mid-analysis: engine stops
  useEffect(
    () => () => {
      if (jobRef.current) void api.post(`/api/analysis/game/${jobRef.current.id}/cancel`).catch(() => {});
    },
    [],
  );

  const start = async (opts: AnalysisOpts) => {
    setError(null);
    const moves = mainlineUci(ctrl);
    const startFen = ctrl.game.root.fen;
    const book = bookPlies(startFen, moves, eco);
    try {
      const r = await api.post<{ id: string; total: number }>('/api/analysis/game', { engineId: opts.engineId, startFen, moves, preset: opts.preset, sides: opts.sides, bookPlies: book.plies, deep: true });
      setLive(Array<GameEval | null>(moves.length + 1).fill(null));
      setJob({ id: r.id, key: gameKey(ctrl), done: 0, total: r.total, pass: 1, opts, startFen, moves, book });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const cancel = () => {
    if (job) void api.post(`/api/analysis/game/${job.id}/cancel`).catch(() => {});
    setJob(null);
    setLive(null);
  };
  return { job, live, result, error, start, cancel };
}

/** «20″», «2′ 05″» */
function fmtSecs(s: number): string {
  const r = Math.max(1, Math.round(s));
  return r < 90 ? `${r}″` : `${Math.floor(r / 60)}′ ${String(r % 60).padStart(2, '0')}″`;
}

const pct = (a: number | null) => (a === null ? '—' : `${Math.round(a)}%`);

/** Counter columns: symbol, category, color (see --q-* in styles.css), label. */
const COUNTERS: Array<{ cls: MoveClass; sym: string; q: string; el: string; en: string }> = [
  { cls: 'brilliant', sym: '!!', q: 'brilliant', el: 'Εξαιρετική κίνηση (θυσία)', en: 'Brilliant move (sacrifice)' },
  { cls: 'great', sym: '□', q: 'only', el: 'Μοναδική κίνηση', en: 'Only move' },
  { cls: 'book', sym: 'Book', q: 'book', el: 'Θεωρία', en: 'Theory' },
  { cls: 'inaccuracy', sym: '?!', q: 'dubious', el: 'Ανακρίβεια', en: 'Inaccuracy' },
  { cls: 'mistake', sym: '?', q: 'mistake', el: 'Λάθος', en: 'Mistake' },
  { cls: 'blunder', sym: '??', q: 'blunder', el: 'Σοβαρό λάθος', en: 'Blunder' },
  { cls: 'missed', sym: 'Missed', q: 'missed', el: 'Χαμένη νίκη', en: 'Missed win' },
];

const PHASES: Array<[Phase, string, string]> = [
  ['opening', 'Άνοιγμα', 'Opening'],
  ['middlegame', 'Μέσο', 'Middle'],
  ['endgame', 'Φινάλε', 'Endgame'],
];

/** Move classifications: symbol (also on the board, see REVIEW_BADGE in Board.tsx), color, label. */
export const CLASS_INFO: Record<MoveClass, { sym: string; q: string; el: string; en: string }> = {
  brilliant: { sym: '!!', q: 'brilliant', el: 'Εξαιρετική κίνηση', en: 'Brilliant move' },
  great: { sym: '□', q: 'only', el: 'Μοναδική κίνηση', en: 'Only move' },
  best: { sym: '✓', q: 'best', el: 'Η καλύτερη κίνηση', en: 'Best move' },
  good: { sym: '•', q: 'fine', el: 'Καλή κίνηση', en: 'Good move' },
  book: { sym: '', q: 'book', el: 'Θεωρία', en: 'Theory' },
  inaccuracy: { sym: '?!', q: 'dubious', el: 'Ανακρίβεια', en: 'Inaccuracy' },
  mistake: { sym: '?', q: 'mistake', el: 'Λάθος', en: 'Mistake' },
  blunder: { sym: '??', q: 'blunder', el: 'Σοβαρό λάθος', en: 'Blunder' },
  missed: { sym: '×', q: 'missed', el: 'Χαμένη νίκη', en: 'Missed win' },
};

/** Engine line with move numbers, starting from the position before move `m`: "24. ♕xh7 ♚xh7 25. ♖h3+". */
function lineText(m: MoveReview, san: string[], style: NotationStyle): string {
  let no = parseInt(m.label, 10) || 1;
  let white = m.white;
  const out: string[] = [];
  san.forEach((s, i) => {
    if (white) out.push(`${no}.`);
    else if (!i) out.push(`${no}...`);
    out.push(displaySan(s, style));
    if (!white) no++;
    white = !white;
  });
  return out.join(' ');
}

/** Move with its classification symbol in notation style: "24. ♕xh7??". */
export function moveText(m: MoveReview, style: NotationStyle): string {
  return `${m.label.slice(0, m.label.length - m.san.length)}${displaySan(m.san, style)}${NAG_TEXT[m.nag] ?? ''}`;
}

interface Props {
  ctrl: GameController;
  fa: FullAnalysis;
  /** game result, if still valid for the game */
  valid: ReviewResult | null;
  names: { white: string; black: string };
  style: NotationStyle;
  graphOn: boolean;
  onToggleGraph: () => void;
  onRuru: () => void;
  practice: { count: number; mine: boolean };
  onPractice: () => void;
  /** move classification badges / analysis arrows on the board */
  badgesOn: boolean;
  onToggleBadges: () => void;
  arrowsOn: boolean;
  onToggleArrows: () => void;
  /** practice or training mode: Ruru stays silent (would give away the solution) */
  quiet: boolean;
  /** post-review view: "Coach" (only Ruru's box) or "Summary" (accuracy, counters, critical moments) */
  view: 'coach' | 'summary';
  onView: (v: 'coach' | 'summary') => void;
  /** next jump (clicking a counter) keeps the "Summary" view active */
  onHoldView: () => void;
}

export function ReviewPanel({ ctrl, fa, valid, names, style, graphOn, onToggleGraph, onRuru, practice, onPractice, badgesOn, onToggleBadges, arrowsOn, onToggleArrows, quiet, view, onView, onHoldView }: Props) {
  const settings = useApp((s) => s.settings);
  const engines = (settings?.engines ?? []).filter((e) => !e.human);
  const [engineId, setEngineId] = useState(settings?.defaultEngine ?? engines[0]?.id ?? '');
  const [preset, setPreset] = useState<AnalysisPreset>('fast');
  const [sides, setSides] = useState<Sides>('both');
  const [symbols, setSymbols] = useState(true);
  const [evals, setEvals] = useState(true);
  const [variations, setVariations] = useState(false);
  /** moves with "Show continuation" expanded */
  const [lines, setLines] = useState<Record<number, boolean>>({});
  /** "Critical moments": collapsed by default */
  const [momentsOpen, setMomentsOpen] = useState(false);
  const eco = useEcoBook();
  useEffect(() => {
    if (!engines.some((e) => e.id === engineId) && engines[0]) setEngineId(settings?.defaultEngine ?? engines[0].id);
  }, [engines, engineId, settings?.defaultEngine]);

  const moves = useMemo(() => mainlineUci(ctrl), [ctrl, ctrl.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const startFen = ctrl.game.root.fen;
  const book = useMemo(() => bookPlies(startFen, moves, eco), [startFen, moves, eco]);
  const spec = ANALYSIS_PRESETS[preset];
  const plies = moves.length;
  // honest upper-bound estimate: out-of-book positions distributed across workers using each engine's time limit
  // (the server runs locally), plus up to 16 deeper-check positions; Lc0 / Maia runs in a single process
  const engine = engines.find((e) => e.id === engineId);
  const workers = engine && parallelEngine(engine) ? analysisWorkers(navigator.hardwareConcurrency || 4) : 0;
  const positions = Math.max(0, plies + 1 - book.plies);
  const checks = Math.min(2 * DEEP_CHECKS, Math.ceil(plies / 5));
  const scan = (workers ? Math.ceil(positions / workers) * spec.scan.movetime : positions * spec.movetime) / 1000 + 0.5;
  const deep = (workers ? Math.ceil(checks / workers) * spec.deep.movetime : checks * spec.movetime * 2.5) / 1000;
  const job = fa.job;
  const busy = Boolean(job);
  const el = language() === 'el';
  const review = valid?.review ?? null;
  const main = useMemo(() => [ctrl.game.root, ...ctrl.game.mainline()], [ctrl, ctrl.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasAnalysis = useMemo(() => hasGameAnalysis(ctrl), [ctrl, ctrl.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = ctrl.node.isMainline() ? ctrl.node.ply : -1;

  /** Click on counter: next (wrapping) move of that classification and side after the current one. */
  const cycle = (white: boolean, cls: MoveClass) => {
    if (!review) return;
    const list = review.moves.filter((m) => m.white === white && m.cls === cls);
    if (!list.length) return;
    const next = list.find((m) => m.ply > cur) ?? list[0];
    const n = main[next.ply];
    if (n && n !== ctrl.node) {
      onHoldView();
      ctrl.goTo(n);
    }
  };

  /** "Next critical": next (wrapping) move with a classification symbol (!! ! ?! ? ??) or missed win, for either side. */
  const nextCritical = () => {
    if (!review) return;
    const list = review.moves.filter((m) => m.cls !== null && (m.nag !== 0 || m.cls === 'missed'));
    const next = list.find((m) => m.ply > cur) ?? list[0];
    if (next && main[next.ply]) ctrl.goTo(main[next.ply]);
  };

  const addLine = (m: MoveReview) => {
    if (!valid || !m.best) return;
    const parent = main[m.ply - 1];
    if (!parent) return;
    let first: GameNode | null = null;
    ctrl.edit(() => {
      first = addBestLine(ctrl, parent, m.best!.uci, valid.evals[m.ply - 1]);
    });
    if (first) ctrl.goTo(first);
  };

  const sideRow = (white: boolean, s: SideReview) => {
    const nm = (white ? names.white : names.black) || (white ? L('Λευκά', 'White') : L('Μαύρα', 'Black'));
    return (
      <div className="rv-side" key={white ? 'w' : 'b'}>
        <div className="rv-who">
          <span className={`rv-dot ${white ? 'white' : 'black'}`} />
          <span className="rv-name" title={nm}>
            {nm}
          </span>
        </div>
        <div className="rv-acc" title={L('Ακρίβεια (χωρίς τις κινήσεις θεωρίας)', 'Accuracy (without book moves)')}>
          {s.analysed ? pct(s.accuracy) : '—'}
        </div>
        <div className="rv-acpl" title={L('Μέση απώλεια σε εκατοστά πιονιού', 'Average centipawn loss')}>
          ACPL {s.analysed && s.acpl !== null ? s.acpl : '—'}
        </div>
        <div className="rv-phases">
          {PHASES.map(([ph, elx, en]) => {
            const v = s.analysed ? s.phases[ph] : null;
            return (
              <div className="rv-ph" key={ph} title={`${L(elx, en)}: ${pct(v)}`}>
                <span className="rv-ph-l">{L(elx, en)}</span>
                <span className="rv-ph-bar">
                  <span style={{ width: `${v ?? 0}%` }} className={v === null ? '' : v >= 85 ? 'hi' : v >= 65 ? 'mid' : 'lo'} />
                </span>
                <span className="rv-ph-v">{v === null ? '—' : Math.round(v)}</span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  /** "Show continuation" and "+ Variation" for a move with a known best line */
  const lineButtons = (m: MoveReview) => (
    <>
      {m.best && m.best.san.length > 1 && (
        <button
          className="kb-chip rv-more"
          aria-expanded={Boolean(lines[m.ply])}
          onClick={() => setLines((o) => ({ ...o, [m.ply]: !o[m.ply] }))}
          title={lines[m.ply] ? L('Απόκρυψη της συνέχειας', 'Hide the continuation') : L('Η συνέχεια της μηχανής μετά την καλύτερη κίνηση', 'The engine’s continuation after the best move')}
        >
          <ChevronDown size={12} />
          {L('Δες συνέχεια', 'Show line')}
        </button>
      )}
      {m.best && (
        <button className="kb-chip rv-add" onClick={() => addLine(m)} title={L('Πρόσθεσε την καλύτερη συνέχεια ως βαριάντα', 'Add the best continuation as a variation')}>
          <Plus size={12} />
          {L('Βαριάντα', 'Variation')}
        </button>
      )}
    </>
  );

  /**
   * Ruru's box: the current mainline move, its classification, commentary (no blank line when Ruru
   * stays silent), and on mistakes, the best move with "Show continuation" / "+ Variation".
   */
  const coachBox = () => {
    const m = review && cur > 0 ? review.moves[cur - 1] : undefined;
    const info = m?.cls ? CLASS_INFO[m.cls] : null;
    const msg = quiet
      ? L('Η Ruru σωπαίνει όσο λύνεις την άσκηση.', 'Ruru stays quiet while you solve the exercise.')
      : cur < 0
        ? L('Είσαι σε βαριάντα — η Ruru σχολιάζει την κύρια γραμμή.', 'You are in a variation — Ruru comments on the main line.')
        : !m
          ? L('Η Ruru σχολιάζει κάθε κίνηση: πάτα › ή «Επόμενη κρίσιμη».', 'Ruru comments on every move: press › or “Next key move”.')
          : !m.coach
            ? L('Αυτή η πλευρά δεν αναλύθηκε.', 'This side was not analysed.')
            : null;
    const text = msg ?? (m?.coach ? (el ? m.coach.el : m.coach.en) : '');
    const error = Boolean(m && !quiet && m.best && m.best.uci[0] !== m.uci && (m.nag === 2 || m.nag === 4 || m.nag === 6 || m.cls === 'missed'));
    return (
      <div className={`rv-coach${info && !quiet ? ` q-bd-${info.q}` : ''}`}>
        <div className="rv-coach-head">
          <img src="/icon.png?v=3.0.0" alt="" className="rv-coach-owl" />
          {m && !quiet ? (
            <>
              {info && (
                <span className={`rv-coach-cls q-${info.q}`}>
                  {m.cls === 'book' ? <BookOpen size={13} aria-hidden /> : <b>{info.sym}</b>} {L(info.el, info.en)}
                </span>
              )}
              <span className="rv-coach-move">{`${m.label.slice(0, m.label.length - m.san.length)}${displaySan(m.san, style)}`}</span>
              {m.cls && <span className="rv-coach-eval">{formatEval(m.after.cp, m.after.mate)}</span>}
            </>
          ) : (
            <span className="rv-coach-name">Ruru</span>
          )}
          <span className="spacer" />
          <button className="icon-btn" disabled={cur <= 0} onClick={() => main[cur - 1] && ctrl.goTo(main[cur - 1])} title={L('Προηγούμενη κίνηση', 'Previous move')}>
            <ChevronLeft size={15} />
          </button>
          <button className="icon-btn" disabled={cur < 0 || cur >= main.length - 1} onClick={() => main[cur + 1] && ctrl.goTo(main[cur + 1])} title={L('Επόμενη κίνηση', 'Next move')}>
            <ChevronRight size={15} />
          </button>
          <button className="kb-chip rv-next" disabled={quiet} onClick={nextCritical} title={L('Η επόμενη κίνηση με !! □ ?! ? ?? ή χαμένη νίκη', 'The next move with !! □ ?! ? ?? or a missed win')}>
            <SkipForward size={12} />
            {L('Επόμενη κρίσιμη', 'Next key move')}
          </button>
        </div>
        {text && (
          <p className="rv-coach-text" aria-live="polite">
            {msg ??
              coachSegments(text).map((sg, i) =>
                'san' in sg ? (
                  <b key={i} className="rv-san">
                    {displaySan(sg.san, style)}
                  </b>
                ) : (
                  <span key={i}>{sg.text}</span>
                ),
              )}
          </p>
        )}
        {error && m?.best && (
          <>
            <div className="rv-coach-best">
              <span className="rv-best">
                {L('καλύτερη', 'best')}: <b>{displaySan(m.best.san[0], style)}</b>
              </span>
              {lineButtons(m)}
            </div>
            {lines[m.ply] && m.best.san.length > 1 && <div className="rv-line">{lineText(m, m.best.san, style)}</div>}
          </>
        )}
      </div>
    );
  };

  const moments = review ? review.keyMoments.map((p) => review.moves[p - 1]).filter(Boolean) : [];
  const sideList: Array<[boolean, SideReview]> = review ? ([[true, review.white], [false, review.black]] as Array<[boolean, SideReview]>).filter(([, s]) => s.analysed) : [];

  /** Start / stop, engine, depth, side */
  const runControls = (
    <>
      {busy ? (
        <button className="kb-btn sm danger" onClick={fa.cancel} title={L('Διακοπή της ανάλυσης', 'Stop the analysis')}>
          <Square size={13} />
          {L('Διακοπή', 'Stop')}
        </button>
      ) : (
        <button
          className="kb-btn sm primary"
          disabled={!engineId || !plies}
          onClick={() => void fa.start({ engineId, preset, sides, evals, symbols, variations })}
          title={plies ? L('Ανάλυση όλης της παρτίδας', 'Analyse the whole game') : L('Η παρτίδα δεν έχει κινήσεις', 'The game has no moves')}
        >
          <Play size={13} />
          {review ? L('Ξανά', 'Again') : L('Έναρξη', 'Start')}
        </button>
      )}
      <select value={engineId} onChange={(e) => setEngineId(e.target.value)} disabled={busy} title={L('Μηχανή', 'Engine')}>
        {engines.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
          </option>
        ))}
      </select>
      <select value={preset} onChange={(e) => setPreset(e.target.value as AnalysisPreset)} disabled={busy} title={L('Βάθος ανάλυσης', 'Analysis depth')}>
        <option value="fast">{L('Αστραπιαία', 'Fast')}</option>
        <option value="normal">{L('Κανονική', 'Balanced')}</option>
        <option value="deep">{L('Βαθιά', 'Deep')}</option>
      </select>
      <select value={sides} onChange={(e) => setSides(e.target.value as Sides)} disabled={busy} title={L('Πλευρά', 'Side')}>
        <option value="both">{L('Και οι δύο', 'Both sides')}</option>
        <option value="white">{L('Μόνο Λευκά', 'White only')}</option>
        <option value="black">{L('Μόνο Μαύρα', 'Black only')}</option>
      </select>
    </>
  );
  const chips = (
    <>
      <button className="kb-chip" aria-pressed={graphOn} onClick={onToggleGraph} title={graphOn ? L('Απόκρυψη γραφήματος αξιολόγησης', 'Hide the evaluation graph') : L('Εμφάνιση γραφήματος αξιολόγησης', 'Show the evaluation graph')}>
        <Activity size={13} />
        {L('Γράφημα', 'Graph')}
      </button>
      <button className="kb-chip" aria-pressed={badgesOn} onClick={onToggleBadges} title={L('Σήματα κατηγορίας (!! □ ✓ ?! ? ?? ×) στη σκακιέρα', 'Class badges (!! □ ✓ ?! ? ?? ×) on the board')}>
        <Tag size={13} />
        {L('Σήματα', 'Badges')}
      </button>
      <button
        className="kb-chip"
        aria-pressed={arrowsOn}
        onClick={onToggleArrows}
        title={L('Βέλη ανάλυσης: πράσινο η καλύτερη, πορτοκαλί η απειλή μετά από λάθος, τιρκουάζ η καλή κίνηση που παίχτηκε', 'Analysis arrows: green the best move, orange the threat after a mistake, teal a good move that was played')}
      >
        <MoveUpRight size={13} />
        {L('Βέλη', 'Arrows')}
      </button>
    </>
  );
  const clearBtn = (
    <button
      className="kb-btn sm"
      disabled={!hasAnalysis || ctrl.locked}
      onClick={() => clearGameAnalysis(ctrl)}
      title={L('Αφαιρεί σύμβολα ανάλυσης (!! ! ?! ? ??) και [%eval] από την παρτιτούρα (με Αναίρεση)', 'Removes analysis symbols (!! ! ?! ? ??) and [%eval] from the notation (undoable)')}
    >
      <Eraser size={14} />
      {L('Καθαρισμός ανάλυσης', 'Clear analysis')}
    </button>
  );
  const progressOrOpts = job ? (
    <div className="rv-progress">
      <Progress value={job.total ? job.done / job.total : 0} label={`${job.pass === 2 ? L('Βαθύτερος έλεγχος κρίσιμων στιγμών', 'Deeper check of key moments') : L('Σάρωση', 'Scan')} · ${job.done} / ${job.total}`} />
    </div>
  ) : (
    <div className="rv-opts">
      <label className="check">
        <input type="checkbox" checked={symbols} onChange={(e) => setSymbols(e.target.checked)} /> {L('Σύμβολα (!, ?, ??) στην παρτιτούρα', 'Symbols (!, ?, ??) in notation')}
      </label>
      <label className="check">
        <input type="checkbox" checked={evals} onChange={(e) => setEvals(e.target.checked)} /> {L('[%eval] σε κάθε κίνηση', '[%eval] on every move')}
      </label>
      <label className="check">
        <input type="checkbox" checked={variations} onChange={(e) => setVariations(e.target.checked)} /> {L('βαριάντες στα ??', 'variations on ??')}
      </label>
      <span className="muted">
        {plies
          ? L(
              `${plies} ημικιν.${book.plies ? ` (${book.plies} θεωρία)` : ''} · έως ~${fmtSecs(scan + deep)}`,
              `${plies} plies${book.plies ? ` (${book.plies} book)` : ''} · up to ~${fmtSecs(scan + deep)}`,
            )
          : L('Η παρτίδα δεν έχει κινήσεις.', 'The game has no moves.')}
      </span>
    </div>
  );

  // before review (or when the game changed): settings and start controls, as usual
  if (!review) {
    return (
      <div className="panel review-panel">
        <div className="rv-head">
          {runControls}
          <span className="spacer" />
          {chips}
        </div>
        {progressOrOpts}
        {!busy && hasAnalysis && <div className="rv-actions">{clearBtn}</div>}
        {fa.error && <div className="rv-error">{fa.error}</div>}
        {!busy && fa.result && <p className="muted small rv-note">{L('Η παρτίδα άλλαξε μετά την ανάλυση — πάτα «Έναρξη» για νέα.', 'The game changed after the analysis — press “Start” for a new one.')}</p>}
        {!busy && !fa.result && plies > 0 && (
          <p className="muted small rv-note">
            {L('Σύμβολα !! ! ?! ? ??, ακρίβεια ανά φάση, κρίσιμες στιγμές και εξάσκηση στα λάθη. Η παρτιτούρα μένει καθαρή.', 'Symbols !! ! ?! ? ??, accuracy per phase, key moments and mistake practice. The notation stays clean.')}
          </p>
        )}
      </div>
    );
  }

  const summary = view === 'summary';
  return (
    <div className={`panel review-panel${summary ? '' : ' coach-view'}`}>
      <div className="rv-head">
        <div className="kb-sgc rv-views" role="tablist" aria-label={L('Όψη της ανάλυσης', 'Analysis view')}>
          <button role="tab" aria-selected={!summary} aria-pressed={!summary} onClick={() => onView('coach')} title={L('Το σχόλιο της Ruru για την τρέχουσα κίνηση', 'Ruru’s comment on the current move')}>
            <img src="/icon.png?v=3.0.0" alt="" className="rv-owl" />
            {L('Προπονητής', 'Coach')}
          </button>
          <button role="tab" aria-selected={summary} aria-pressed={summary} onClick={() => onView('summary')} title={L('Ακρίβειες, μετρητές, κρίσιμες στιγμές', 'Accuracies, counters, key moments')}>
            <ListChecks size={14} />
            {L('Σύνοψη', 'Summary')}
          </button>
        </div>
        <span className="spacer" />
        {chips}
      </div>
      {fa.error && <div className="rv-error">{fa.error}</div>}

      {!summary ? (
        <>
          {job && progressOrOpts}
          {coachBox()}
        </>
      ) : (
        <>
          <div className="rv-head">{runControls}</div>
          {progressOrOpts}

          <div className="rv-sides">{sideList.map(([w, s]) => sideRow(w, s))}</div>

          <div className="rv-counts" role="table" aria-label={L('Σύμβολα ανά πλευρά', 'Symbols per side')}>
            <div className="rv-crow head" role="row">
              <span />
              {COUNTERS.map((c) => (
                <span key={c.cls} className={`rv-sym q-${c.q}`} title={L(c.el, c.en)} role="columnheader">
                  {c.cls === 'book' ? L('Θεωρ.', 'Theory') : c.cls === 'missed' ? L('Χαμ.', 'Missed') : c.sym}
                </span>
              ))}
            </div>
            {sideList.map(([white, s]) => (
              <div className="rv-crow" role="row" key={white ? 'w' : 'b'}>
                <span className={`rv-dot ${white ? 'white' : 'black'}`} title={white ? L('Λευκά', 'White') : L('Μαύρα', 'Black')} />
                {COUNTERS.map((c) => {
                  const n = s.counts[c.cls];
                  return (
                    <button
                      key={c.cls}
                      className={`rv-cnt q-${c.q}${n ? '' : ' zero'}`}
                      disabled={!n}
                      onClick={() => cycle(white, c.cls)}
                      title={n ? L(`${c.el}: ${n} — κλικ για την επόμενη`, `${c.en}: ${n} — click for the next one`) : L(c.el, c.en)}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="rv-actions">
            <button className="kb-btn sm" onClick={nextCritical} title={L('Η επόμενη κίνηση με !! □ ?! ? ?? ή χαμένη νίκη, με το σχόλιο της Ruru', 'The next move with !! □ ?! ? ?? or a missed win, with Ruru’s comment')}>
              <SkipForward size={14} />
              {L('Επόμενη κρίσιμη', 'Next key move')}
            </button>
            <button
              className="kb-btn sm"
              disabled={!practice.count}
              onClick={onPractice}
              title={
                practice.count
                  ? practice.mine
                    ? L('Από τη θέση πριν από κάθε λάθος σου: βρες την καλύτερη κίνηση', 'From the position before each of your mistakes: find the best move')
                    : L('Από τη θέση πριν από κάθε λάθος της παρτίδας: βρες την καλύτερη κίνηση', 'From the position before each mistake of the game: find the best move')
                  : L('Κανένα λάθος για εξάσκηση', 'No mistakes to practise')
              }
            >
              <Target size={14} />
              {practice.mine ? L('Εξάσκηση στα λάθη μου', 'Practise my mistakes') : L('Εξάσκηση στα λάθη', 'Practise the mistakes')}
              {practice.count > 0 && <span className="rv-badge">{practice.count}</span>}
            </button>
            <button className="kb-btn sm" onClick={onRuru}>
              <img src="/icon.png?v=3.0.0" alt="" className="rv-owl" />
              {L('Τι λέει η Ruru;', 'What does Ruru say?')}
            </button>
            {clearBtn}
          </div>

          {moments.length > 0 && (
            <div className="rv-moments">
              <button className="rv-h rv-fold" aria-expanded={momentsOpen} onClick={() => setMomentsOpen((o) => !o)}>
                {momentsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                {L('Κρίσιμες στιγμές', 'Key moments')} ({moments.length})
              </button>
              {momentsOpen &&
                moments.map((m) => {
                  const q = m.cls === 'brilliant' ? 'brilliant' : m.cls === 'great' ? 'only' : m.cls === 'inaccuracy' ? 'dubious' : m.cls === 'mistake' ? 'mistake' : m.cls === 'missed' ? 'missed' : 'blunder';
                  const open = Boolean(lines[m.ply]) && Boolean(m.best);
                  return (
                    <div key={m.ply} className={`rv-km${cur === m.ply ? ' on' : ''}`}>
                      <div className="rv-km-row">
                        <button className="rv-km-main" onClick={() => main[m.ply] && ctrl.goTo(main[m.ply])}>
                          <b className={`q-${q}`}>{moveText(m, style)}</b>
                          {m.reason && <span className="rv-why">{el ? m.reason.el : m.reason.en}</span>}
                          {m.best?.san.length ? (
                            <span className="rv-best">
                              {L('καλύτερη', 'best')}: {displaySan(m.best.san[0], style)}
                            </span>
                          ) : null}
                        </button>
                        {lineButtons(m)}
                      </div>
                      {open && m.best && <div className="rv-line">{lineText(m, m.best.san, style)}</div>}
                    </div>
                  );
                })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
