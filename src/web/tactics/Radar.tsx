/**
 * «Ραντάρ»: οι τελευταίες Ν παρτίδες ενός παίκτη από μια βάση περνούν από την πλήρη ανάλυση (μόνο η πλευρά του) και
 * βγαίνει προφίλ 8 δεξιοτήτων (core/radar.ts). Κλικ σε άξονα: τα ακριβότερα λάθη του, κλικ σε λάθος: η παρτίδα σε
 * εκείνη την κίνηση. Στις ρυθμίσεις ui: `radarCfg` (βάση, παίκτης, παρτίδες) και `radar` (το τελευταίο αποτέλεσμα).
 */
import { useEffect, useRef, useState } from 'react';
import { F_NULL, Position } from '../../core/chess.ts';
import { parseGames } from '../../core/pgn.ts';
import { computeRadar, SKILLS, type RadarGame, type RadarResult, type Skill } from '../../core/radar.ts';
import { bookPlies, reviewGame, type GameEval } from '../../core/review.ts';
import { api, type DbInfo } from '../api.ts';
import { useEcoBook } from '../eco.ts';
import { L } from '../i18n.ts';
import { newTabId, reportError, useApp } from '../store.ts';
import { setUiLater } from './store.ts';

const NAMES: Record<Skill, [string, string]> = {
  openings: ['Ανοίγματα', 'Openings'],
  tactics: ['Τακτική', 'Tactics'],
  calculation: ['Υπολογισμός', 'Calculation'],
  positional: ['Στρατηγική', 'Positional'],
  defense: ['Άμυνα', 'Defense'],
  endgame: ['Φινάλε', 'Endgame'],
  time: ['Χρόνος', 'Time'],
  resilience: ['Αντοχή', 'Resilience'],
};
/** 0 = όλες οι παρτίδες του παίκτη */
const COUNTS = [10, 20, 50, 100, 0];
/** κλίμακα 0..100: κύριοι κύκλοι κάθε 20 (με αριθμό), δευτερεύοντες κάθε 5 */
const MAJOR = [20, 40, 60, 80, 100];
const MINOR = Array.from({ length: 19 }, (_, i) => (i + 1) * 5).filter((v) => v % 20);
const CONF: Record<'high' | 'medium' | 'low', [string, string]> = { high: ['υψηλή βεβαιότητα', 'high confidence'], medium: ['μέτρια βεβαιότητα', 'medium confidence'], low: ['χαμηλή βεβαιότητα', 'low confidence'] };
interface Saved {
  player: string;
  db: string;
  at: number;
  result: RadarResult;
}
interface Progress {
  i: number;
  n: number;
  done: number;
  total: number;
}

/** «5:23» / «1:05:23» / «12.5» → δευτερόλεπτα */
// shortcut: ίδιο με το clockSecs του core/moveTimes.ts (κλάδος moves-table), να ενωθούν όταν μπουν και τα δύο
const clockSecs = (c: string): number | null => (/^\d+(:\d+){0,2}(\.\d+)?$/.test(c) ? c.split(':').reduce((a, x) => a * 60 + Number(x), 0) : null);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function Chart({ result }: { result: RadarResult }) {
  const R = 120;
  const at = (i: number, v: number) => {
    const a = (Math.PI * 2 * i) / SKILLS.length - Math.PI / 2;
    return [160 + Math.cos(a) * R * v, 160 + Math.sin(a) * R * v];
  };
  const ring = (v: number) => SKILLS.map((_, i) => at(i, v).join(',')).join(' ');
  return (
    <svg className="radar-chart" viewBox="-70 -20 460 360" role="img" aria-label={L('Ραντάρ δεξιοτήτων', 'Skill radar')}>
      {MINOR.map((v) => (
        <polygon key={v} points={ring(v / 100)} className="radar-ring minor" />
      ))}
      {MAJOR.map((v) => (
        <polygon key={v} points={ring(v / 100)} className="radar-ring" />
      ))}
      {SKILLS.map((s, i) => {
        const [x, y] = at(i, 1);
        const [lx, ly] = at(i, 1.17);
        return (
          <g key={s}>
            <line x1={160} y1={160} x2={x} y2={y} className="radar-ring" />
            <text x={lx} y={ly} textAnchor={Math.abs(lx - 160) < 5 ? 'middle' : lx > 160 ? 'start' : 'end'} dominantBaseline="middle" className="radar-label">
              {L(...NAMES[s])}
            </text>
          </g>
        );
      })}
      <polygon points={SKILLS.map((s, i) => at(i, (result.axes[s].score ?? 0) / 100).join(',')).join(' ')} className="radar-area" />
      {MAJOR.map((v) => (
        <text key={v} x={164} y={160 - (R * v) / 100} dominantBaseline="middle" className="radar-tick">
          {v}
        </text>
      ))}
    </svg>
  );
}

export function Radar({ active }: { active: boolean }) {
  const ui = useApp((s) => (s.settings?.ui ?? {}) as Record<string, unknown>);
  const myGames = useApp((s) => s.settings?.myGames);
  const openTab = useApp((s) => s.openTab);
  const eco = useEcoBook();
  const [dbs, setDbs] = useState<DbInfo[]>([]);
  const [players, setPlayers] = useState<string[]>([]);
  const [prog, setProg] = useState<Progress | null>(null);
  const [live, setLive] = useState<RadarResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Skill | null>(null);
  const stop = useRef<{ stopped: boolean; job?: string }>({ stopped: false });

  const saved = ui.radar as Saved | undefined;
  const cfg = { db: '', player: '', games: 20, sideW: 420, ...(ui.radarCfg as object | undefined) } as { db: string; player: string; games: number; sideW: number };
  const [sideW, setSideW] = useState<number | null>(null);
  const db = dbs.some((d) => d.id === cfg.db) ? cfg.db : (dbs.find((d) => d.kind === 'mygames') ?? dbs[0])?.id ?? '';
  const player = cfg.player || myGames?.lichess || myGames?.chesscom || '';
  const set = (patch: Partial<typeof cfg>) => setUiLater({ radarCfg: { ...cfg, db, player, ...patch } });

  useEffect(() => {
    if (active) api.get<{ databases: DbInfo[] }>('/api/library').then((r) => setDbs(r.databases), reportError);
  }, [active]);
  useEffect(() => {
    if (!db || !active) return;
    const t = setTimeout(() => {
      api.get<Array<{ name: string }>>(`/api/db/${db}/players?prefix=${encodeURIComponent(player)}&limit=20`).then((r) => setPlayers(r.map((p) => p.name)), () => setPlayers([]));
    }, 250);
    return () => clearTimeout(t);
  }, [db, player, active]);
  // κλείσιμο στη μέση: η μηχανή σταματά
  useEffect(
    () => () => {
      stop.current.stopped = true;
      if (stop.current.job) void api.post(`/api/analysis/game/${stop.current.job}/cancel`).catch(() => {});
    },
    [],
  );

  const run = async () => {
    setError(null);
    setLive(null);
    setOpen(null);
    const me = { stopped: false } as { stopped: boolean; job?: string };
    stop.current = me;
    const games: RadarGame[] = [];
    try {
      const info = await api.get<{ ids: number[] }>(`/api/db/${db}/player?name=${encodeURIComponent(player)}`);
      const ids = (cfg.games > 0 ? info.ids.slice(-cfg.games) : info.ids).reverse();
      for (let i = 0; i < ids.length && !me.stopped; i++) {
        setProg({ i, n: ids.length, done: 0, total: 0 });
        const { pgn } = await api.get<{ pgn: string }>(`/api/db/${db}/game/${ids[i]}`);
        const g = parseGames(pgn)[0]?.game;
        const h = g?.headers ?? {};
        const color = h.White?.toLowerCase() === player.toLowerCase() ? 'white' : h.Black?.toLowerCase() === player.toLowerCase() ? 'black' : null;
        if (!g || !color) continue;
        const main = g.mainline();
        const moves: string[] = [];
        for (const n of main) {
          if (n.move & F_NULL || !n.parent) break;
          moves.push(Position.fromFen(n.parent.fen).moveToUci(n.move));
        }
        if (moves.length < 10) continue;
        const startFen = g.root.fen;
        const book = eco ? bookPlies(startFen, moves, eco) : { plies: 0, opening: null };
        const job = await api.post<{ id: string }>('/api/analysis/game', { startFen, moves, preset: 'fast', sides: color, bookPlies: book.plies, deep: false });
        me.job = job.id;
        let j: { status: string; done: number; total: number; evals: Array<GameEval | null>; error?: string };
        do {
          await sleep(700);
          j = await api.get(`/api/analysis/game/${job.id}`);
          if (!me.stopped) setProg({ i, n: ids.length, done: j.done, total: j.total });
        } while (j.status === 'running' && !me.stopped);
        me.job = undefined;
        if (j.status === 'error') throw new Error(j.error ?? L('Σφάλμα ανάλυσης', 'Analysis error'));
        if (j.status !== 'done') break;
        const review = reviewGame({ startFen, moves, evals: j.evals, sides: color, bookPlies: book.plies, opening: book.opening });
        const res = h.Result === '1/2-1/2' ? 'draw' : (h.Result === '1-0') === (color === 'white') ? 'win' : 'loss';
        games.push({
          gameId: ids[i],
          title: `${h.White ?? '?'} – ${h.Black ?? '?'}`,
          color,
          result: res,
          opponentElo: Number(color === 'white' ? h.BlackElo : h.WhiteElo) || null,
          moves: review.moves,
          evals: j.evals,
          clocks: [null, ...main.slice(0, moves.length).map((n) => clockSecs(n.clock))],
        });
        setLive(computeRadar(games));
      }
      if (games.length) setUiLater({ radar: { player, db, at: Date.now(), result: computeRadar(games) } satisfies Saved });
      else if (!me.stopped) setError(L('Δεν βρέθηκαν παρτίδες του παίκτη για ανάλυση.', 'No games of this player to analyse.'));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      if (stop.current === me) setProg(null);
    }
  };
  const cancel = () => {
    stop.current.stopped = true;
    if (stop.current.job) void api.post(`/api/analysis/game/${stop.current.job}/cancel`).catch(() => {});
    setProg(null);
  };

  // ο διαχωριστής αλλάζει πλάτος στο sidebar· το ραντάρ γεμίζει ό,τι μένει
  const dragSide = (e: React.PointerEvent) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    const start = e.clientX;
    const orig = sideW ?? cfg.sideW;
    let w = orig;
    el.classList.add('active');
    const move = (ev: PointerEvent) => setSideW((w = Math.min(Math.max(280, orig - (ev.clientX - start)), innerWidth - 360)));
    const up = () => {
      el.classList.remove('active');
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      set({ sideW: Math.round(w) });
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };

  const result = live ?? saved?.result ?? null;
  const ax = open && result ? result.axes[open] : null;

  return (
    <div className="tx coords-page">
      <div className="tx-main radar-main" style={{ '--radar-side': `${sideW ?? cfg.sideW}px` } as React.CSSProperties}>
        <section className="tx-board radar-box" aria-label={L('Ραντάρ', 'Radar')}>
          {result ? <Chart result={result} /> : <p className="faint small">{L('Διάλεξε παίκτη και πάτα «Ανάλυση».', 'Pick a player and press “Analyse”.')}</p>}
        </section>
        <div className="splitter vertical" onPointerDown={dragSide} title={L('Σύρε για αλλαγή μεγέθους', 'Drag to resize')} />
        <aside className="tx-side">
          <div className="panel tx-task coords">
            <h3>{L('Ραντάρ', 'Radar')}</h3>
            <p className="small faint">{L('Οι παρτίδες ενός παίκτη από τη μηχανή: πού είναι δυνατός, πού χάνει.', 'A player’s games through the engine: where they’re strong, where they lose.')}</p>
            <label className="coords-row">
              <span className="small faint">{L('Βάση', 'Database')}</span>
              <select className="input" value={db} disabled={Boolean(prog)} onChange={(e) => set({ db: e.target.value })}>
                {dbs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="coords-row">
              <span className="small faint">{L('Παίκτης', 'Player')}</span>
              <input className="input" list="radar-players" value={player} disabled={Boolean(prog)} onChange={(e) => set({ player: e.target.value })} />
              <datalist id="radar-players">
                {players.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </label>
            <div className="coords-row">
              <span className="small faint">{L('Τελευταίες παρτίδες', 'Last games')}</span>
              <div className="kb-sgc" role="group" aria-label={L('Τελευταίες παρτίδες', 'Last games')}>
                {COUNTS.map((n) => (
                  <button key={n} type="button" aria-pressed={cfg.games === n} disabled={Boolean(prog)} onClick={() => set({ games: n })}>
                    {n || L('Όλες', 'All')}
                  </button>
                ))}
              </div>
              <input
                className="input radar-count"
                type="number"
                min={1}
                step={1}
                placeholder={L('Άλλος αριθμός', 'Custom number')}
                aria-label={L('Άλλος αριθμός παρτίδων', 'Custom number of games')}
                value={COUNTS.includes(cfg.games) ? '' : cfg.games}
                disabled={Boolean(prog)}
                onChange={(e) => {
                  const n = Math.floor(Number(e.target.value));
                  if (n >= 1) set({ games: n });
                }}
              />
            </div>
            {prog ? (
              <>
                <p className="small tnum" aria-live="polite">
                  {L(`Παρτίδα ${prog.i + 1} / ${prog.n}`, `Game ${prog.i + 1} / ${prog.n}`)}
                  {prog.total ? ` · ${Math.round((prog.done / prog.total) * 100)}%` : ''}
                </p>
                <progress style={{ width: '100%' }} max={prog.n} value={prog.i + (prog.total ? prog.done / prog.total : 0)} />
                <button type="button" className="btn btn-secondary" onClick={cancel}>
                  {L('Διακοπή', 'Stop')}
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-primary" disabled={!db || !player.trim()} onClick={() => void run()}>
                {L('Ανάλυση', 'Analyse')}
              </button>
            )}
            {error && <p className="error-text small">{error}</p>}
          </div>
          {result && (
            <div className="panel tx-task radar-axes">
              <p className="small faint tnum">
                {!live && saved && `${saved.player} · `}
                {L(`${result.games} παρτίδες · ${result.moves} κινήσεις`, `${result.games} games · ${result.moves} moves`)}
                {result.accuracy !== null && L(` · ακρίβεια ${result.accuracy}% · ~${result.elo} Elo`, ` · accuracy ${result.accuracy}% · ~${result.elo} Elo`)}
              </p>
              {SKILLS.map((s) => {
                const a = result.axes[s];
                return (
                  <button key={s} type="button" className="radar-axis" aria-expanded={open === s} onClick={() => setOpen(open === s ? null : s)}>
                    <span>{L(...NAMES[s])}</span>
                    <b className="tnum">{a.score ?? '—'}</b>
                    <span className="small faint tnum">{a.sample ? L(`${a.sample} κιν. · ~${a.elo} Elo · ${CONF[a.confidence][0]}`, `${a.sample} ${a.sample === 1 ? 'move' : 'moves'} · ~${a.elo} Elo · ${CONF[a.confidence][1]}`) : L('χωρίς δείγμα', 'no sample')}</span>
                    <i style={{ width: `${a.score ?? 0}%` }} aria-hidden />
                  </button>
                );
              })}
              {ax && (
                <div className="radar-spots">
                  <p className="small faint">{ax.costliest.length ? L('Πού κόστισε:', 'Where it cost you:') : L('Κανένα σοβαρό λάθος εδώ.', 'No serious mistakes here.')}</p>
                  {ax.costliest.map((p) => (
                    <button key={`${p.gameId}:${p.ply}`} type="button" className="btn btn-secondary btn-sm" title={p.title} onClick={() => openTab({ id: newTabId('game'), kind: 'game', title: p.title, source: { dbId: live ? db : (saved?.db ?? db), gameId: p.gameId }, ply: p.ply })}>
                      {p.label}
                      {p.best ? L(` (καλύτερο ${p.best})`, ` (best ${p.best})`) : ''}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
