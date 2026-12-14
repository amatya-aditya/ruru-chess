/**
 * «Ραντάρ»: οι τελευταίες Ν παρτίδες ενός παίκτη από μια βάση περνούν από την πλήρη ανάλυση (μόνο η πλευρά του) και
 * βγαίνει προφίλ 8 δεξιοτήτων (core/radar.ts). Κλικ σε άξονα: τα ακριβότερα λάθη του, κλικ σε λάθος: η παρτίδα σε
 * εκείνη την κίνηση. Στις ρυθμίσεις ui: `radarCfg` (βάση, παίκτης, παρτίδες) και `radar` (το τελευταίο αποτέλεσμα).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
/** tooltip κάθε άξονα: τι μετρά (ποιες κινήσεις μετρούν) */
const HELP: Record<Skill, [string, string]> = {
  openings: ['Οι κινήσεις σου στο άνοιγμα, αφού τελειώσει η θεωρία (βιβλίο).', 'Your opening moves after known theory (book) ends.'],
  tactics: ['Κρίσιμες θέσεις εκτός ανοίγματος (η καλύτερη κίνηση ≥12% πιθανότητα νίκης πάνω από τη 2η) όπου η καλύτερη είναι αλλαγή, σαχ ή προαγωγή.', 'Critical positions outside the opening (best move ≥12% win chance above the 2nd best) where the best move is a capture, check or promotion.'],
  calculation: ['Όλες οι κρίσιμες θέσεις εκτός ανοίγματος (η καλύτερη ≥12% πάνω από τη 2η), αναγκαστικές ή όχι· περιέχει και την Τακτική.', 'All critical positions outside the opening (best move ≥12% above the 2nd), forcing or not; includes every Tactics move.'],
  positional: ['Ήσυχες θέσεις μέσου παιχνιδιού, χωρίς μία ξεκάθαρα καλύτερη κίνηση.', 'Quiet middlegame positions with no single clearly best move.'],
  defense: ['Κινήσεις όταν ήσουν χειρότερα (κάτω από 45% πιθανότητα νίκης).', 'Moves played when you were worse (under 45% win chance).'],
  endgame: ['Οι κινήσεις σου στο φινάλε.', 'Your moves in the endgame.'],
  time: ['Κινήσεις με λιγότερο από 60″ στο ρολόι (χρειάζεται χρόνους στο PGN).', 'Moves played with under 60 seconds on your clock (needs clock times in the PGN).'],
  resilience: ['Κινήσεις σε σχεδόν χαμένη θέση (κάτω από 30%) και η κίνηση αμέσως μετά από δικό σου λάθος· +4 για κάθε σωσμένη χαμένη παρτίδα, −4 για κάθε χαμένη κερδισμένη.', 'Moves when nearly lost (under 30%) and the move right after your own mistake; +4 per lost game saved, −4 per won game lost.'],
};
/** πώς βγαίνει το σκορ (ίδιο για όλους τους άξονες, core/radar.ts) */
const HOW: [string, string] = [
  'Σκορ: ακρίβεια μηχανής σε αυτές τις κινήσεις, με βάρος την πολυπλοκότητα της θέσης και τη δύναμη του αντιπάλου, τραβηγμένη προς το συνολικό σου επίπεδο όταν είναι λίγες, σε κλίμακα 0–99.',
  'Score: engine accuracy on these moves, weighted by how sharp the position was and by opponent strength, pulled toward your overall level when there are few of them, on a 0–99 scale.',
];
const helpOf = (s: Skill) => `${L(...HELP[s])} ${L(...HOW)}`;
/** hover σε άξονα (ετικέτα ραντάρ ή γραμμή στο sidebar): tooltip στο χρώμα του θέματος, δίπλα στο ποντίκι */
interface Tip {
  s: Skill;
  x: number;
  y: number;
}
type TipFn = (t: Tip | null) => void;
const tipProps = (s: Skill, onTip: TipFn) => ({
  onMouseMove: (e: React.MouseEvent) => onTip({ s, x: e.clientX, y: e.clientY }),
  onMouseLeave: () => onTip(null),
});

function SkillTip({ tip }: { tip: Tip }) {
  const ref = useRef<HTMLDivElement>(null);
  // δεξιά-κάτω από το ποντίκι· αν δεν χωρά (μετρημένο μέγεθος), από την άλλη πλευρά
  useLayoutEffect(() => {
    const el = ref.current!;
    const r = el.getBoundingClientRect();
    el.style.left = `${tip.x + 14 + r.width > innerWidth - 8 ? tip.x - 14 - r.width : tip.x + 14}px`;
    el.style.top = `${tip.y + 18 + r.height > innerHeight - 8 ? tip.y - 14 - r.height : tip.y + 18}px`;
  });
  return (
    <div ref={ref} className="radar-tip" role="tooltip">
      <b>{L(...NAMES[tip.s])}</b>
      <p>{L(...HELP[tip.s])}</p>
      <p className="faint">{L(...HOW)}</p>
    </div>
  );
}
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

function Chart({ result, onTip }: { result: RadarResult; onTip: TipFn }) {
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
            <text x={lx} y={ly} textAnchor={Math.abs(lx - 160) < 5 ? 'middle' : lx > 160 ? 'start' : 'end'} dominantBaseline="middle" className="radar-label" {...tipProps(s, onTip)}>
              {L(...NAMES[s])}
            </text>
          </g>
        );
      })}
      <polygon points={SKILLS.map((s, i) => at(i, (result.axes[s].score ?? 0) / 100).join(',')).join(' ')} className="radar-area" />
      {SKILLS.map((s, i) => {
        const v = result.axes[s].score;
        if (v === null) return null;
        // λίγο έξω από την κορυφή, στην ίδια ακτίνα
        const [vx, vy] = at(i, v / 100 + 12 / R);
        return (
          <text key={s} x={vx} y={vy} textAnchor="middle" dominantBaseline="middle" className="radar-val">
            {v}
          </text>
        );
      })}
      {/* οι αριθμοί της κλίμακας στη μέση της πλευράς Ανοίγματα–Τακτική, μακριά από τα σκορ (που είναι πάνω στους άξονες) */}
      {MAJOR.map((v) => {
        const [x0, y0] = at(0, v / 100);
        const [x1, y1] = at(1, v / 100);
        return (
          <text key={v} x={(x0 + x1) / 2} y={(y0 + y1) / 2} textAnchor="middle" dominantBaseline="middle" className="radar-tick">
            {v}
          </text>
        );
      })}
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
  /** ό,τι γράφεται στο κουτί αριθμού όσο έχει focus (για να μπορεί να αδειάσει πριν μπει νέος αριθμός) */
  const [draft, setDraft] = useState<string | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const db = dbs.some((d) => d.id === cfg.db) ? cfg.db : (dbs.find((d) => d.kind === 'mygames') ?? dbs[0])?.id ?? '';
  // το «Οι παρτίδες μου» μπορεί να έχει πολλούς λογαριασμούς χωρισμένους με κόμμα: ο πρώτος
  const player = cfg.player || (myGames?.lichess || myGames?.chesscom || '').split(',')[0].trim();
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
          {result ? <Chart result={result} onTip={setTip} /> : <p className="faint small">{L('Διάλεξε παίκτη και πάτα «Ανάλυση».', 'Pick a player and press “Analyse”.')}</p>}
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
                {/* ο τρέχων αριθμός· γράψε άλλον για όσες παρτίδες θες */}
                <input
                  className="radar-count tnum"
                  type="number"
                  min={1}
                  step={1}
                  placeholder={L('Όλες', 'All')}
                  title={L('Αριθμός παρτίδων: γράψε όποιον θες', 'Number of games: type any number')}
                  aria-label={L('Αριθμός παρτίδων', 'Number of games')}
                  data-custom={!COUNTS.includes(cfg.games) || undefined}
                  value={draft ?? (cfg.games || '')}
                  disabled={Boolean(prog)}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    const n = Math.floor(Number(e.target.value));
                    if (n >= 1) set({ games: n });
                  }}
                  onBlur={() => setDraft(null)}
                />
              </div>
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
                  <button key={s} type="button" className="radar-axis" aria-description={helpOf(s)} {...tipProps(s, setTip)} aria-expanded={open === s} onClick={() => setOpen(open === s ? null : s)}>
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
      {tip && <SkillTip tip={tip} />}
    </div>
  );
}
