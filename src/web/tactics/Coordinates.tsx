/**
 * Coordinate trainer ("Improve -> Coordinates"):
 *  - "Find square": click the prompted square on the board.
 *  - "Name square": type or pick the name of the highlighted square.
 * Settings, per-config personal bests, per-square stats (heatmap), and the last 10 sessions
 * are persisted under `ui.coords`, `ui.coordsBest`, `ui.coordsStats`, and `ui.coordsHistory`.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { parseSquare } from '../../core/chess.ts';
import { choicesFor, FILES, pickSquare, RANKS, recordAnswer, squarePool, strength, type CoordStats } from '../../core/coords.ts';
import { intlLocale } from '../../core/lang.ts';
import { Board } from '../components/Board.tsx';
import { L, language } from '../i18n.ts';
import { useApp } from '../store.ts';
import { useBoardSettings } from './common.tsx';
import { setUiLater } from './store.ts';
import './tactics.css';

const EMPTY = '8/8/8/8/8/8/8/8 w - - 0 1';
const DURATIONS = [15, 30, 60, 120];
const CHOICES = [2, 3, 4, 6];
const FLASH_MS = 700;
type Side = 'white' | 'black';

interface Cfg {
  mode: 'find' | 'name';
  side: Side | 'random';
  pick: 'random' | 'weak';
  timed: boolean;
  /** Duration in seconds. */
  duration: number;
  files: boolean;
  ranks: boolean;
  /** Find mode: also flash or pin the square name over the board. */
  prompt: boolean;
  promptMode: 'flash' | 'always';
  /** File and rank ranges, e.g. "abcdefgh" and "12345678". */
  fileSet: string;
  rankSet: string;
  answer: 'type' | 'choose';
  choices: number;
}

const DEFAULTS: Cfg = {
  mode: 'find',
  side: 'white',
  pick: 'random',
  timed: true,
  duration: 30,
  files: true,
  ranks: true,
  prompt: true,
  promptMode: 'flash',
  fileSet: FILES,
  rankSet: RANKS,
  answer: 'type',
  choices: 4,
};

interface Run {
  side: Side;
  start: number;
  /** null: untimed session. */
  endAt: number | null;
  target: string;
  shownAt: number;
  choices: string[];
  score: number;
  misses: number;
  streak: number;
  bestStreak: number;
}

interface Past {
  at: number;
  mode: Cfg['mode'];
  side: Side;
  score: number;
  misses: number;
  secs: number;
}

/** Personal best key scoped to identical trainer settings. */
const bestKey = (c: Cfg) =>
  [
    c.mode,
    c.side,
    c.pick,
    c.fileSet,
    c.rankSet,
    `${+c.files}${+c.ranks}`,
    c.mode === 'find' && c.prompt ? c.promptMode : '-',
    c.mode === 'name' ? `${c.answer}${c.answer === 'choose' ? c.choices : ''}` : '-',
    c.timed ? c.duration : 'u',
  ].join(':');

const fmtSecs = (s: number) => (s < 60 ? `${s}″` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);

export function Coordinates({ active }: { active: boolean }) {
  const bs = useBoardSettings();
  const ui = useApp((s) => (s.settings?.ui ?? {}) as Record<string, unknown>);
  const cfg: Cfg = { ...DEFAULTS, ...(ui.coords as Partial<Cfg> | undefined) };
  const showCfg = ui.coordsSettingsOpen !== false;
  const set = (patch: Partial<Cfg>) => setUiLater({ coords: { ...cfg, ...patch } });
  const bests = (ui.coordsBest ?? {}) as Record<string, number>;
  const stats = (ui.coordsStats ?? {}) as CoordStats;
  const history = (Array.isArray(ui.coordsHistory) ? ui.coordsHistory : []) as Past[];
  const pool = useMemo(() => squarePool(cfg.fileSet, cfg.rankSet), [cfg.fileSet, cfg.rankSet]);
  const best = bests[bestKey(cfg)] ?? 0;

  const [run, setRun] = useState<Run | null>(null);
  const [last, setLast] = useState<(Past & { best: boolean; bestStreak: number }) | null>(null);
  const [flash, setFlash] = useState<{ sq: string; ok: boolean } | null>(null);
  const [promptOn, setPromptOn] = useState(false);
  const [typed, setTyped] = useState('');
  const [now, setNow] = useState(() => Date.now());

  // Latest refs so the interval effect stays stable across renders
  const statsRef = useRef(stats);
  statsRef.current = stats;
  const runRef = useRef<Run | null>(null);
  runRef.current = run;

  const next = (prev: string | null) => {
    const target = pickSquare(pool, prev, cfg.pick === 'weak' ? statsRef.current : null);
    return {
      target,
      shownAt: Date.now(),
      choices: cfg.mode === 'name' && cfg.answer === 'choose' ? choicesFor(target, pool, cfg.choices) : [],
    };
  };

  const finish = (r: Run) => {
    if (!runRef.current) return;
    runRef.current = null;
    const secs = Math.round((Math.min(Date.now(), r.endAt ?? Infinity) - r.start) / 1000);
    const past: Past = { at: Date.now(), mode: cfg.mode, side: r.side, score: r.score, misses: r.misses, secs };
    const isBest = r.score > best;
    setUiLater({
      coordsHistory: [past, ...history].slice(0, 10),
      ...(isBest ? { coordsBest: { ...bests, [bestKey(cfg)]: r.score } } : {}),
    });
    setLast({ ...past, best: isBest, bestStreak: r.bestStreak });
    setRun(null);
  };

  const finishRef = useRef(finish);
  finishRef.current = finish;

  // Countdown (timed) or elapsed clock (untimed); only recreated when a session starts/stops
  const isRunning = Boolean(run);
  useEffect(() => {
    if (!isRunning) return;
    const t = setInterval(() => {
      const cur = runRef.current;
      if (!cur) return;
      const ts = Date.now();
      setNow(ts);
      if (cur.endAt && ts >= cur.endAt) finishRef.current(cur);
    }, 100);
    return () => clearInterval(t);
  }, [isRunning]);

  // Leaving the tab cancels an active session without recording a partial score
  useEffect(() => {
    if (!active) setRun(null);
  }, [active]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 250);
    return () => clearTimeout(t);
  }, [flash]);

  // "Flash" mode: show the target square briefly over the board on each new prompt
  useEffect(() => {
    if (!run || cfg.mode !== 'find' || !cfg.prompt) {
      setPromptOn(false);
      return;
    }
    setPromptOn(true);
    if (cfg.promptMode === 'always') return;
    const t = setTimeout(() => setPromptOn(false), FLASH_MS);
    return () => clearTimeout(t);
  }, [run?.target, run?.shownAt, cfg.mode, cfg.prompt, cfg.promptMode]);

  const start = () => {
    const side: Side = cfg.side === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : cfg.side;
    const t = Date.now();
    setLast(null);
    setTyped('');
    setNow(t);
    setRun({
      side,
      start: t,
      endAt: cfg.timed ? t + cfg.duration * 1000 : null,
      ...next(null),
      score: 0,
      misses: 0,
      streak: 0,
      bestStreak: 0,
    });
  };

  const answer = (sq: string) => {
    if (!run) return;
    const ok = sq === run.target;
    const nextStats = recordAnswer(statsRef.current, run.target, ok, Date.now() - run.shownAt);
    statsRef.current = nextStats;
    setUiLater({ coordsStats: nextStats });
    setFlash({ sq: cfg.mode === 'find' ? sq : run.target, ok });
    const streak = ok ? run.streak + 1 : 0;
    const base = { ...run, streak, bestStreak: Math.max(run.bestStreak, streak) };
    setRun(ok ? { ...base, score: run.score + 1, ...next(run.target) } : { ...base, misses: run.misses + 1 });
  };

  const side = run?.side ?? last?.side ?? (cfg.side === 'black' ? 'black' : 'white');
  const shapes = [
    ...(run && cfg.mode === 'name' ? [{ color: 'B', from: parseSquare(run.target), to: parseSquare(run.target) }] : []),
    ...(flash ? [{ color: flash.ok ? 'G' : 'R', from: parseSquare(flash.sq), to: parseSquare(flash.sq) }] : []),
  ];
  const clock = run ? (run.endAt ? Math.max(0, Math.ceil((run.endAt - now) / 1000)) : Math.floor((now - run.start) / 1000)) : 0;
  const sideName = (s: Side) => (s === 'white' ? L('Λευκά', 'White') : L('Μαύρα', 'Black'));
  const coordinates = cfg.files && cfg.ranks ? true : cfg.files ? 'files' : cfg.ranks ? 'ranks' : false;
  const locale = intlLocale(language());

  const seg = <T extends string | number>(label: string, value: T, opts: Array<[T, string]>, onPick: (v: T) => void) => (
    <div className="coords-row">
      <span className="small faint">{label}</span>
      <div className="kb-sgc" role="group" aria-label={label}>
        {opts.map(([v, text]) => (
          <button key={String(v)} type="button" aria-pressed={value === v} onClick={() => onPick(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );

  const range = (label: string, all: string, cur: string, key: 'fileSet' | 'rankSet') => (
    <div className="coords-row">
      <span className="small faint">{label}</span>
      <div className="kb-sgc coords-range" role="group" aria-label={label}>
        {[...all].map((ch) => (
          <button
            key={ch}
            type="button"
            aria-pressed={cur.includes(ch)}
            onClick={() =>
              set({
                [key]: cur.includes(ch) ? cur.replace(ch, '') || cur : [...all].filter((x) => x === ch || cur.includes(x)).join(''),
              })
            }
          >
            {ch}
          </button>
        ))}
      </div>
    </div>
  );

  const practiced = Object.values(stats).filter((s) => s.a);
  const totalA = practiced.reduce((n, s) => n + s.a, 0);
  const totalC = practiced.reduce((n, s) => n + s.c, 0);
  const totalMs = practiced.reduce((n, s) => n + s.ms, 0);

  return (
    <div className="tx coords-page">
      <div className="tx-main">
        <section className="tx-board" aria-label={L('Σκακιέρα', 'Board')}>
          <Board
            fen={EMPTY}
            orientation={side}
            movable="none"
            theme={bs.theme}
            pieceSet={bs.pieceSet}
            coordinates={coordinates}
            animationMs={0}
            shapes={shapes}
            onSquareClick={run && cfg.mode === 'find' ? (sq) => answer('abcdefgh'[sq & 7] + ((sq >> 4) + 1)) : undefined}
          />
          {run && promptOn && <div className="coords-board-prompt">{run.target}</div>}
        </section>
        <aside className="tx-side">
          <div className="panel tx-task coords">
            {run ? (
              <>
                {cfg.mode === 'find' ? (
                  <div className="coords-target tnum" aria-live="polite">
                    {run.target}
                  </div>
                ) : cfg.answer === 'choose' ? (
                  <div className="coords-choices">
                    {run.choices.map((c) => (
                      <button key={c} type="button" className="btn btn-secondary" onClick={() => answer(c)}>
                        {c}
                      </button>
                    ))}
                  </div>
                ) : (
                  <input
                    className="input coords-type"
                    autoFocus
                    value={typed}
                    maxLength={2}
                    placeholder="e4"
                    aria-label={L('Όνομα τετραγώνου', 'Square name')}
                    onChange={(e) => {
                      const v = e.target.value.toLowerCase().replace(/[^a-h1-8]/g, '');
                      if (/^[a-h][1-8]$/.test(v)) {
                        answer(v);
                        setTyped('');
                      } else setTyped(v);
                    }}
                  />
                )}
                <p className="tnum">
                  {L('Σκορ', 'Score')} {run.score} · {L('σερί', 'streak')} {run.streak} · {fmtSecs(clock)}
                </p>
                <button type="button" className="btn btn-secondary" onClick={() => finish(run)}>
                  {L('Τέλος', 'Stop')}
                </button>
              </>
            ) : (
              <>
                <div className="coords-head">
                  <h3>{L('Συντεταγμένες', 'Coordinates')}</h3>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-expanded={showCfg}
                    onClick={() => setUiLater({ coordsSettingsOpen: !showCfg })}
                  >
                    {L('Ρυθμίσεις', 'Settings')} {showCfg ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
                  </button>
                </div>
                {last && (
                  <p className="tnum">
                    {L('Σκορ', 'Score')} {last.score} ({last.misses} {last.misses === 1 ? L('λάθος', 'miss') : L('λάθη', 'misses')},{' '}
                    {L('καλύτερο σερί', 'best streak')} {last.bestStreak})
                    {last.best ? ` · ${L('ρεκόρ', 'best')}` : ''}
                  </p>
                )}
                {showCfg && (
                  <>
                    {seg(
                      L('Άσκηση', 'Mode'),
                      cfg.mode,
                      [
                        ['find', L('Βρες το τετράγωνο', 'Find square')],
                        ['name', L('Ονόμασε το τετράγωνο', 'Name square')],
                      ],
                      (mode) => set({ mode }),
                    )}
                    {seg(
                      L('Πλευρά', 'Side'),
                      cfg.side,
                      [
                        ['white', sideName('white')],
                        ['random', L('Τυχαία', 'Random')],
                        ['black', sideName('black')],
                      ],
                      (s) => set({ side: s }),
                    )}
                    {seg(
                      L('Τετράγωνα', 'Squares'),
                      cfg.pick,
                      [
                        ['random', L('Τυχαία', 'Random')],
                        ['weak', L('Πρώτα τα αδύναμα', 'Weak first')],
                      ],
                      (pick) => set({ pick }),
                    )}
                    <div className="coords-row">
                      <span className="small faint">{L('Χρόνος (δευτερόλεπτα)', 'Time (seconds)')}</span>
                      <div className="coords-inline">
                        <div className="kb-sgc" role="group" aria-label={L('Χρόνος', 'Time')}>
                          {DURATIONS.map((d) => (
                            <button key={d} type="button" aria-pressed={cfg.timed && cfg.duration === d} onClick={() => set({ timed: true, duration: d })}>
                              {d}
                            </button>
                          ))}
                          <button type="button" aria-pressed={!cfg.timed} onClick={() => set({ timed: false })}>
                            {L('Χωρίς', 'Untimed')}
                          </button>
                        </div>
                        <input
                          className="input coords-secs"
                          type="number"
                          min={5}
                          max={3600}
                          value={cfg.duration}
                          aria-label={L('Δικός σου χρόνος σε δευτερόλεπτα', 'Custom time in seconds')}
                          onChange={(e) => {
                            const n = Math.round(Number(e.target.value));
                            if (n >= 5 && n <= 3600) set({ timed: true, duration: n });
                          }}
                        />
                      </div>
                    </div>
                    <div className="coords-row">
                      <span className="small faint">{L('Στη σκακιέρα', 'On the board')}</span>
                      <div className="coords-inline">
                        <label className="check">
                          <input type="checkbox" checked={cfg.files} onChange={(e) => set({ files: e.target.checked })} /> {L('Γράμματα (a-h)', 'Files (a-h)')}
                        </label>
                        <label className="check">
                          <input type="checkbox" checked={cfg.ranks} onChange={(e) => set({ ranks: e.target.checked })} /> {L('Αριθμοί (1-8)', 'Ranks (1-8)')}
                        </label>
                        {cfg.mode === 'find' && (
                          <label className="check">
                            <input type="checkbox" checked={cfg.prompt} onChange={(e) => set({ prompt: e.target.checked })} />{' '}
                            {L('Το τετράγωνο πάνω της', 'Square on the board')}
                          </label>
                        )}
                      </div>
                    </div>
                    {cfg.mode === 'find' &&
                      cfg.prompt &&
                      seg(
                        L('Εμφάνιση', 'Show'),
                        cfg.promptMode,
                        [
                          ['flash', L('Στιγμιαία', 'Flash')],
                          ['always', L('Πάντα', 'Always')],
                        ],
                        (promptMode) => set({ promptMode }),
                      )}
                    {cfg.mode === 'name' &&
                      seg(
                        L('Απάντηση', 'Answer'),
                        cfg.answer,
                        [
                          ['type', L('Γράψε', 'Type')],
                          ['choose', L('Διάλεξε', 'Choose')],
                        ],
                        (a) => set({ answer: a }),
                      )}
                    {cfg.mode === 'name' &&
                      cfg.answer === 'choose' &&
                      seg(
                        L('Επιλογές', 'Choices'),
                        cfg.choices,
                        CHOICES.map((n) => [n, String(n)] as [number, string]),
                        (choices) => set({ choices }),
                      )}
                    {range(L('Γράμματα (εύρος)', 'Files (range)'), FILES, cfg.fileSet, 'fileSet')}
                    {range(L('Αριθμοί (εύρος)', 'Ranks (range)'), RANKS, cfg.rankSet, 'rankSet')}
                  </>
                )}
                <p className="faint small tnum">
                  {L('Ρεκόρ με αυτές τις ρυθμίσεις:', 'Best with these settings:')} {best} · {pool.length} {L('τετράγωνα', 'squares')}
                </p>
                <button type="button" className="btn btn-primary" onClick={start}>
                  {L('Ξεκίνα', 'Start')}
                </button>
              </>
            )}
          </div>
          {!run && (
            <div className="panel tx-task coords">
              <h3>{L('Πόσο καλά τα ξέρεις', 'How well you know them')}</h3>
              <div className="coords-heat" role="img" aria-label={L('Χάρτης: πράσινα τα γνωστά, κόκκινα τα αδύναμα', 'Map: green known, red weak')}>
                {[...RANKS].reverse().flatMap((r) =>
                  [...FILES].map((f) => {
                    const s = stats[f + r];
                    const k = strength(s);
                    const alpha = s?.a ? 0.3 + Math.min(s.a / 10, 1) * 0.45 : 0.12;
                    return (
                      <span
                        key={f + r}
                        title={s?.a ? `${f + r}: ${s.c}/${s.a}${s.c ? ` · ${(s.ms / s.c / 1000).toFixed(1)}″` : ''}` : f + r}
                        style={{ background: `rgba(${Math.round(214 - 134 * k)}, ${Math.round(92 + 97 * k)}, ${Math.round(92 + 28 * k)}, ${alpha})` }}
                      >
                        {f + r}
                      </span>
                    );
                  }),
                )}
              </div>
              <p className="faint small tnum">
                {practiced.length}/64 {L('τετράγωνα', 'squares')} · {totalA ? Math.round((totalC / totalA) * 100) : 0}% {L('σωστά', 'correct')}
                {totalC ? ` · ${(totalMs / totalC / 1000).toFixed(1)}″` : ''}
              </p>
              {history.length > 0 && (
                <ol className="coords-history small tnum">
                  {history.map((h) => (
                    <li key={h.at}>
                      {new Date(h.at).toLocaleDateString(locale)} · {h.mode === 'find' ? L('Βρες το τετράγωνο', 'Find square') : L('Ονόμασε το τετράγωνο', 'Name square')} · {sideName(h.side)} · {h.score} (
                      {h.misses} ✗) · {fmtSecs(h.secs)}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
