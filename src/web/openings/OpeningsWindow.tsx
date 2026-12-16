/**
 * Καρτέλα «Εξερεύνηση ανοιγμάτων»: τα ονομασμένα ανοίγματα ECO (lichess-org/chess-openings) σε τρεις όψεις. «Βιβλιοθήκη»: οι οικογένειες
 * (Σικελική, Ισπανική…) με αναζήτηση και τις γραμμές τους· «Η βιβλιοθήκη μου»: όσα μαθαίνει ο χρήστης (δεξί κλικ για
 * προσθήκη/αφαίρεση, σε ui.myOpenings)· «Sunburst»: το δέντρο των κινήσεων σε δακτυλίους, όπου κάθε
 * τόξο είναι τόσο μεγάλο όσες ονομασμένες γραμμές έχει από κάτω (κλικ: ζουμ, κλικ στο κέντρο: πίσω). Κάθε γραμμή ανοίγει
 * σε σκακιέρα.
 */
import { useMemo, useState } from 'react';
import { BookmarkCheck, ChartPie, ExternalLink, GitBranch, GraduationCap, Library, Search } from 'lucide-react';
import { START_FEN, playSan } from '../../core/chess.ts';
import type { OpeningInfo } from '../../core/eco.ts';
import { openingFamilies, openingGamePgn, openingOf, openingTree, sanMoves, sunburstArcs, type Arc, type OpeningFamily, type OpeningNode } from '../../core/openingTree.ts';
import { Board } from '../components/Board.tsx';
import { ContextMenu, type MenuItem } from '../components/ui.tsx';
import { Spinner } from '../components/ui/Progress.tsx';
import { useEcoBook } from '../eco.ts';
import { L, fmtNum } from '../i18n.ts';
import { newTabId, useApp } from '../store.ts';
import { setUiLater } from '../tactics/store.ts';
import { Theory } from './Theory.tsx';
import './openings.css';

/** Η γραμμή σε νέα καρτέλα σκακιέρας. */
function openLine(name: string, eco: string, moves: string[]): void {
  const esc = (s: string) => s.replace(/["\\]/g, '');
  const pgn = `[Event "${esc(name)}"]\n[ECO "${esc(eco)}"]\n[Opening "${esc(name)}"]\n\n${movesText(moves)} *\n`;
  useApp.getState().openTab({ id: newTabId('game'), kind: 'game', title: name, pgn });
}

/** Εκπαίδευση ανοιγμάτων από το τέλος της γραμμής, με το χρώμα που έπαιξε την τελευταία κίνηση (π.χ. μαύρα για 1. e4 c5). */
function trainLine(moves: string[]): void {
  const color = moves.length % 2 ? 'white' : 'black';
  useApp.getState().openTab({ id: newTabId('train'), kind: 'trainer', title: L('Εκπαίδευση', 'Training'), dbId: '', color, fen: playSan(START_FEN, moves).fen() });
}

/** Το κουμπί «Εκπαίδευση» δίπλα στο «Σε σκακιέρα». */
const TrainButton = ({ moves }: { moves: string[] }) => (
  <button type="button" className="btn btn-secondary btn-sm" onClick={() => trainLine(moves)} title={L('Εξάσκησε αυτό το άνοιγμα από τις παρτίδες μιας βάσης (π.χ. οι παρτίδες μου)', 'Practise this opening from the games of a database (e.g. My Games)')}>
    <GraduationCap size={14} aria-hidden /> {L('Εκπαίδευση', 'Train')}
  </button>
);

/** Όλο το άνοιγμα (όλες οι γραμμές του ως παραλλαγές) σε νέα καρτέλα σκακιέρας. */
function openWhole(f: OpeningFamily, lines: readonly OpeningInfo[] = f.lines): void {
  useApp.getState().openTab({ id: newTabId('game'), kind: 'game', title: f.name, pgn: openingGamePgn(f.name, f.eco, lines) });
}

/** ['e4', 'c5', 'Nf3'] → «1. e4 c5 2. Nf3» */
const movesText = (moves: string[]): string => moves.map((m, i) => (i % 2 ? m : `${i / 2 + 1}. ${m}`)).join(' ');

function Preview({ moves }: { moves: string[] }) {
  const settings = useApp((s) => s.settings);
  const fen = useMemo(() => {
    try {
      return playSan(START_FEN, moves).fen();
    } catch {
      return START_FEN;
    }
  }, [moves]);
  return <Board fen={fen} orientation="white" movable="none" theme={settings?.boardTheme} pieceSet={settings?.pieceSet} coordinates={false} animationMs={0} frame={false} />;
}

type View = 'library' | 'mine' | 'sunburst';

const EMPTY: string[] = [];
/** Οι γραμμές (pgn) της «βιβλιοθήκης μου». */
const useMine = (): string[] => useApp((s) => ((s.settings?.ui as Record<string, unknown> | undefined)?.myOpenings as string[] | undefined) ?? EMPTY);

function setMine(pgns: string[], add: boolean): void {
  const cur = new Set(((useApp.getState().settings?.ui as Record<string, unknown> | undefined)?.myOpenings as string[] | undefined) ?? []);
  for (const p of pgns) (add ? cur.add(p) : cur.delete(p));
  setUiLater({ myOpenings: [...cur] });
}

/** Πλάτος της δεξιάς στήλης (σύρσιμο του διαχωριστικού, σε ui.openingsSideW): [style για το grid, διαχωριστικό]. */
function useSide(): [React.CSSProperties, React.ReactNode] {
  const saved = useApp((s) => (s.settings?.ui as Record<string, unknown> | undefined)?.openingsSideW as number | undefined) ?? 360;
  const [w, setW] = useState<number | null>(null);
  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    const start = e.clientX;
    const orig = w ?? saved;
    const el = e.currentTarget as HTMLElement;
    el.classList.add('active');
    let cur = orig;
    const move = (ev: PointerEvent) => setW((cur = Math.min(Math.max(orig - (ev.clientX - start), 280), Math.max(280, window.innerWidth - 400))));
    const up = () => {
      el.classList.remove('active');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setUiLater({ openingsSideW: Math.round(cur) });
      setW(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return [{ '--opx-side': `${w ?? saved}px` } as React.CSSProperties, <div className="splitter vertical" onPointerDown={down} title={L('Σύρε για αλλαγή μεγέθους', 'Drag to resize')} />];
}

export function OpeningsWindow() {
  const book = useEcoBook();
  const raw = useApp((s) => (s.settings?.ui as Record<string, unknown> | undefined)?.openingsView);
  const view: View = raw === 'sunburst' || raw === 'mine' ? raw : 'library';
  const mine = useMine();
  const mineEntries = useMemo(() => {
    const set = new Set(mine);
    return book ? book.entries.filter((e) => set.has(e.pgn)) : [];
  }, [book, mine]);
  if (!book) {
    return (
      <div className="opx opx-loading">
        <Spinner label={L('Φόρτωση', 'Loading')} />
      </div>
    );
  }
  return (
    <div className="opx">
      <div className="opx-bar">
        <div className="kb-sgc" role="tablist" aria-label={L('Όψη', 'View')}>
          <button type="button" role="tab" aria-selected={view === 'library'} onClick={() => setUiLater({ openingsView: 'library' })}>
            <Library size={16} aria-hidden /> {L('Βιβλιοθήκη', 'Library')}
          </button>
          <button type="button" role="tab" aria-selected={view === 'mine'} onClick={() => setUiLater({ openingsView: 'mine' })}>
            <BookmarkCheck size={16} aria-hidden /> {L('Η βιβλιοθήκη μου', 'My library')} {mineEntries.length > 0 && <span className="faint">{fmtNum(mineEntries.length)}</span>}
          </button>
          <button type="button" role="tab" aria-selected={view === 'sunburst'} onClick={() => setUiLater({ openingsView: 'sunburst' })}>
            <ChartPie size={16} aria-hidden /> Sunburst
          </button>
        </div>
        <span className="faint small">{L(`${fmtNum(book.entries.length)} ονομασμένες γραμμές`, `${fmtNum(book.entries.length)} named lines`)}</span>
      </div>
      {view === 'sunburst' ? <Sunburst entries={book.entries} /> : view === 'mine' ? <Cards key="mine" entries={mineEntries} mine /> : <Cards key="library" entries={book.entries} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Κάρτες (Βιβλιοθήκη και «Η βιβλιοθήκη μου»)

function Cards({ entries, mine = false }: { entries: readonly OpeningInfo[]; mine?: boolean }) {
  const families = useMemo(() => openingFamilies(entries), [entries]);
  const saved = new Set(useMine());
  const [q, setQ] = useState('');
  const [pickedName, setPicked] = useState<string | null>(null);
  const [line, setLine] = useState<OpeningInfo | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [sideStyle, splitter] = useSide();
  const picked: OpeningFamily | null = families.find((f) => f.name === pickedName) ?? null;

  /** Δεξί κλικ: προσθήκη στη / αφαίρεση από τη «βιβλιοθήκη μου». */
  const menuFor = (e: React.MouseEvent, pgns: string[], what: string, f?: OpeningFamily) => {
    e.preventDefault();
    const all = pgns.every((p) => saved.has(p));
    const add = { label: L(`Προσθήκη ${what} στη βιβλιοθήκη μου`, `Add ${what} to My library`), onClick: () => setMine(pgns, true) };
    const remove = { label: L(`Αφαίρεση ${what} από τη βιβλιοθήκη μου`, `Remove ${what} from My library`), onClick: () => setMine(pgns, false), danger: true };
    const whole = f ? [{ label: L('Όλο το άνοιγμα σε σκακιέρα', 'Open whole opening on board'), onClick: () => openWhole(f) }] : [];
    setMenu({ x: e.clientX, y: e.clientY, items: [...whole, mine || all ? remove : add] });
  };

  const needle = q.trim().toLowerCase();
  const hit = (o: OpeningInfo) => o.name.toLowerCase().includes(needle) || o.eco.toLowerCase() === needle;
  const shown = needle ? families.filter((f) => f.lines.some(hit)) : families;
  const lines = picked ? (needle && !picked.name.toLowerCase().includes(needle) ? picked.lines.filter(hit) : picked.lines) : [];
  const cur = (line && lines.includes(line) ? line : lines[0]) ?? null;

  return (
    <div className="opx-cards" style={sideStyle}>
      <div className="opx-grid-wrap">
        <label className="opx-search">
          <Search size={16} aria-hidden />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('Αναζήτηση: όνομα ή ECO (π.χ. Najdorf, B90)', 'Search: name or ECO (e.g. Najdorf, B90)')} />
        </label>
        <div className="opx-grid">
          {shown.map((f) => {
            const n = needle ? f.lines.filter(hit).length : f.lines.length;
            return (
              <button
                key={f.name}
                type="button"
                className={`opx-card${pickedName === f.name ? ' on' : ''}`}
                onClick={() => {
                  setPicked(f.name);
                  setLine(null);
                }}
                onContextMenu={(e) => menuFor(e, f.lines.map((l) => l.pgn), L(`όλου του ανοίγματος (${f.lines.length})`, `whole opening (${f.lines.length})`), f)}
              >
                <span className="opx-card-name">
                  {f.name} {!mine && f.lines.some((l) => saved.has(l.pgn)) && <BookmarkCheck size={14} className="opx-saved" aria-label={L('Στη βιβλιοθήκη μου', 'In My library')} />}
                </span>
                <span className="faint small">
                  {f.eco} · {L(`${fmtNum(n)} ${n === 1 ? 'γραμμή' : 'γραμμές'}`, `${fmtNum(n)} ${n === 1 ? 'line' : 'lines'}`)}
                </span>
                <span className="opx-moves small">{f.lines[0].pgn}</span>
              </button>
            );
          })}
          {!shown.length && (
            <p className="faint">
              {mine && !entries.length ? L('Η βιβλιοθήκη σου είναι άδεια. Δεξί κλικ σε άνοιγμα ή γραμμή στη Βιβλιοθήκη για να το προσθέσεις.', 'Your library is empty. Right-click an opening or line in Library to add it.') : L('Κανένα άνοιγμα.', 'No openings.')}
            </p>
          )}
        </div>
      </div>
      {splitter}
      <aside className="opx-side panel">
        {picked && cur ? (
          <>
            <h3>{picked.name}</h3>
            <div className="opx-board">
              <Preview moves={sanMoves(cur.pgn)} />
            </div>
            <div className="opx-line-head">
              <span>
                <b>{cur.eco}</b> {cur.name}
              </span>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => openLine(cur.name, cur.eco, sanMoves(cur.pgn))}>
                <ExternalLink size={14} aria-hidden /> {L('Σε σκακιέρα', 'Open on board')}
              </button>
              <TrainButton moves={sanMoves(cur.pgn)} />
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openWhole(picked, lines)} title={L('Όλες οι γραμμές ως παραλλαγές σε μία σκακιέρα', 'All lines as variations on one board')}>
              <GitBranch size={14} aria-hidden /> {L(`Όλο το άνοιγμα σε σκακιέρα (${fmtNum(lines.length)} γραμμές)`, `Open whole opening on board (${fmtNum(lines.length)} lines)`)}
            </button>
            <Theory moves={sanMoves(cur.pgn)} />
            <div className="opx-lines" role="listbox" aria-label={picked.name}>
              {lines.map((o) => (
                <button key={o.name + o.pgn} type="button" role="option" aria-selected={o === cur} className={o === cur ? 'on' : ''} onClick={() => setLine(o)} onDoubleClick={() => openLine(o.name, o.eco, sanMoves(o.pgn))} onContextMenu={(e) => menuFor(e, [o.pgn], L('της γραμμής', 'line'))}>
                  <span className="opx-line-name">
                    <span className="faint">{o.eco}</span> {o.name.split(':').slice(1).join(':').trim() || o.name} {!mine && saved.has(o.pgn) && <BookmarkCheck size={12} className="opx-saved" aria-label={L('Στη βιβλιοθήκη μου', 'In My library')} />}
                  </span>
                  <span className="opx-moves small">{o.pgn}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="faint">{L('Διάλεξε ένα άνοιγμα για να δεις τις γραμμές του. Διπλό κλικ σε γραμμή: σε σκακιέρα. Δεξί κλικ: στη βιβλιοθήκη μου.', 'Pick an opening to see its lines. Double-click a line: open on board. Right-click: My library.')}</p>
        )}
      </aside>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sunburst

const SIZE = 640;
const C = SIZE / 2;
const R0 = 64;
const RINGS = 6;
const RW = (C - 8 - R0) / RINGS;
const HUES = [205, 28, 140, 350, 265, 50, 175, 320, 225, 10, 100, 290];

const pt = (r: number, a: number) => `${(C + r * Math.sin(a)).toFixed(2)} ${(C - r * Math.cos(a)).toFixed(2)}`;

function arcPath(a: Arc): string {
  const r0 = R0 + (a.depth - 1) * RW + 1;
  const r1 = r0 + RW - 2;
  const span = a.a1 - a.a0;
  // ολόκληρος κύκλος: δύο μισά (ένα τόξο SVG δεν κλείνει κύκλο)
  if (span >= 2 * Math.PI - 1e-6) return `M ${pt(r1, 0)} A ${r1} ${r1} 0 1 1 ${pt(r1, Math.PI)} A ${r1} ${r1} 0 1 1 ${pt(r1, 0)} M ${pt(r0, 0)} A ${r0} ${r0} 0 1 0 ${pt(r0, Math.PI)} A ${r0} ${r0} 0 1 0 ${pt(r0, 0)} Z`;
  const pad = Math.min(0.004, span * 0.1);
  const s = a.a0 + pad;
  const e = a.a1 - pad;
  const big = e - s > Math.PI ? 1 : 0;
  return `M ${pt(r1, s)} A ${r1} ${r1} 0 ${big} 1 ${pt(r1, e)} L ${pt(r0, e)} A ${r0} ${r0} 0 ${big} 0 ${pt(r0, s)} Z`;
}

function Sunburst({ entries }: { entries: readonly OpeningInfo[] }) {
  const root = useMemo(() => openingTree(entries), [entries]);
  const [center, setCenter] = useState<OpeningNode>(root);
  const [hover, setHover] = useState<OpeningNode | null>(null);
  const [sideStyle, splitter] = useSide();
  const arcs = useMemo(() => sunburstArcs(center, RINGS), [center]);
  // χρώμα ανά κλάδο του πρώτου δακτυλίου, πιο ανοιχτό όσο βαθαίνει
  const hue = useMemo(() => {
    const m = new Map<OpeningNode, number>();
    center.children.forEach((c, i) => m.set(c, HUES[i % HUES.length]));
    return (n: OpeningNode) => {
      let x: OpeningNode | null = n;
      while (x && x.parent !== center) x = x.parent;
      return x ? (m.get(x) ?? 0) : 0;
    };
  }, [center]);

  const shown = hover ?? center;
  const info = openingOf(shown);
  const name = info?.name ?? L('Αρχική θέση', 'Starting position');

  return (
    <div className="opx-sun" style={sideStyle}>
      <svg className="opx-svg" viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={L('Δέντρο ανοιγμάτων', 'Opening tree')} onMouseLeave={() => setHover(null)}>
        {arcs.map((a) => {
          const mid = (a.a0 + a.a1) / 2;
          const r = R0 + (a.depth - 0.5) * RW;
          const label = (a.a1 - a.a0) * r > 22;
          return (
            <g
              key={a.node.moves.join(' ')}
              className={`opx-arc${hover === a.node ? ' on' : ''}`}
              onMouseEnter={() => setHover(a.node)}
              onClick={() => a.node.children.length && (setCenter(a.node), setHover(null))}
            >
              <path d={arcPath(a)} style={{ fill: `hsl(${hue(a.node)} 55% ${Math.min(42 + a.depth * 7, 84)}%)` }}>
                <title>{`${movesText(a.node.moves)} · ${openingOf(a.node)?.name ?? ''} (${a.node.lines})`}</title>
              </path>
              {label && (
                <text x={C + r * Math.sin(mid)} y={C - r * Math.cos(mid)} dy="0.35em" textAnchor="middle" className="opx-arc-label">
                  {a.node.san}
                </text>
              )}
            </g>
          );
        })}
        <g className="opx-center" onClick={() => center.parent && (setCenter(center.parent), setHover(null))}>
          <circle cx={C} cy={C} r={R0 - 4} />
          <text x={C} y={C} dy="0.35em" textAnchor="middle">
            {center.parent ? '↩ ' + center.san : L('Αρχή', 'Start')}
          </text>
        </g>
      </svg>
      {splitter}
      <aside className="opx-side panel">
        <h3>{name}</h3>
        <p className="faint small">
          {info?.eco ?? ''} · {L(`${fmtNum(shown.lines)} γραμμές από εδώ`, `${fmtNum(shown.lines)} lines from here`)}
        </p>
        <div className="opx-board">
          <Preview moves={shown.moves} />
        </div>
        <p className="opx-moves small">{movesText(shown.moves) || '—'}</p>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => openLine(name, info?.eco ?? '', shown.moves)}>
          <ExternalLink size={14} aria-hidden /> {L('Σε σκακιέρα', 'Open on board')}
        </button>
        {shown.moves.length > 0 && <TrainButton moves={shown.moves} />}
        <p className="faint small">{L('Κλικ σε τόξο: ζουμ σε αυτή τη γραμμή. Κλικ στο κέντρο: πίσω.', 'Click an arc: zoom into that line. Click the centre: back.')}</p>
        <Theory moves={center.moves} />
      </aside>
    </div>
  );
}
