/**
 * Καρτέλα «Βελτίωση»: τρεις σελίδες (Τακτικά, Φινάλε, Στρατηγικά). Τα Φινάλε έχουν δύο μέρη: τα μαθήματα (από
 * τα βασικά ματ ως τις μελέτες, σαν σχολιασμένες παρτίδες) και το παιχνίδι εναντίον του υπολογιστή («Παίξε τη
 * θέση»: κέρδισε ή κράτα ισοπαλία απέναντι στη μηχανή ή σε φίλο)· τα Στρατηγικά είναι τα μαθήματα πάνω σε
 * σχολιασμένες παρτίδες.
 */
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Brain, Radar as RadarIcon, Compass, Crown, GraduationCap, Grid3x3, Puzzle, Swords } from 'lucide-react';
import { L } from '../i18n.ts';
import { useApp, type Tab } from '../store.ts';
import { SECTIONS, sectionName, sectionNote, type Section } from '../tactics/sections.ts';
import { GameLessons } from '../tactics/GameLessons.tsx';
import { EndgameCourse } from '../tactics/EndgameCourse.tsx';
import { setUiLater } from '../tactics/store.ts';
import { EndgamePlay } from '../play/EndgamePlay.tsx';
import { TacticsWindow } from './TacticsWindow.tsx';
import { Coordinates } from '../tactics/Coordinates.tsx';
import { Memory } from '../tactics/Memory.tsx';
import { Radar } from '../tactics/Radar.tsx';
import '../tactics/improve.css';

type TacticsTab = Extract<Tab, { kind: 'tactics' }>;
const EXTRAS = ['coords', 'memory', 'radar'] as const;
type Extra = (typeof EXTRAS)[number];

const ICONS: Record<Section, typeof Puzzle> = { tactics: Puzzle, endgame: Crown, strategy: Compass };

export function ImproveWindow({ tab, active }: { tab: TacticsTab; active: boolean }) {
  const saved = useApp((s) => (s.settings?.ui as Record<string, unknown> | undefined)?.improvePage);
  // και οι «Συντεταγμένες» / «Μνήμη» / «Ραντάρ»: σελίδες χωρίς συλλογές, γι' αυτό όχι στα SECTIONS
  const page: Section | Extra = EXTRAS.includes(saved as Extra) ? (saved as Extra) : SECTIONS.includes(saved as Section) ? (saved as Section) : 'tactics';
  // κάθε σελίδα φορτώνεται την πρώτη φορά που ανοίγει και μετά μένει (κρατά το puzzle που λύνεις)
  const visited = useRef(new Set<Section | Extra>());
  visited.current.add(page);
  // μία σειρά πλοήγησης: οι σελίδες αριστερά και, στα Τακτικά, οι τρόποι και τα εργαλεία τους (portal εδώ)
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement>(null);
  // Memory / Radar widen the bar: while the mode strip would scroll (hiding its last modes, e.g. Coordinates), labels
  // give way step by step (data-tight, improve.css). Recomputed from scratch on every resize / content change.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const fit = () => {
      const modes = nav.querySelector<HTMLElement>('.imp-modes');
      delete nav.dataset.tight;
      for (const step of ['1', '1 2', '1 2 3']) {
        if (!modes || modes.scrollWidth <= modes.clientWidth) return;
        nav.dataset.tight = step;
      }
    };
    const resize = new ResizeObserver(fit);
    resize.observe(nav);
    const content = new MutationObserver(fit);
    content.observe(nav, { childList: true, subtree: true, characterData: true });
    fit();
    return () => {
      resize.disconnect();
      content.disconnect();
    };
  }, []);

  return (
    <div className="improve">
      <nav className="imp-nav" ref={navRef} aria-label={L('Βελτίωση', 'Improve')}>
        <div className="kb-sgc imp-sections" data-guide="improve" role="tablist" aria-label={L('Βελτίωση', 'Improve')}>
          {SECTIONS.map((s) => {
            const Icon = ICONS[s];
            return (
              <button key={s} type="button" role="tab" data-guide={`nav-${s}`} aria-selected={s === page} aria-label={sectionName(s)} title={sectionNote(s)} onClick={() => s !== page && setUiLater({ improvePage: s })}>
                <Icon aria-hidden />
                <span className="imp-lbl">{sectionName(s)}</span>
              </button>
            );
          })}
          <button type="button" role="tab" aria-selected={page === 'coords'} aria-label={L('Συντεταγμένες', 'Coordinates')} title={L('Μάθε τα τετράγωνα της σκακιέρας', 'Learn the board squares')} onClick={() => page !== 'coords' && setUiLater({ improvePage: 'coords' })}>
            <Grid3x3 aria-hidden />
            <span className="imp-lbl">{L('Συντεταγμένες', 'Coordinates')}</span>
          </button>
          <button type="button" role="tab" aria-selected={page === 'memory'} aria-label={L('Μνήμη', 'Memory')} title={L('Απομνημόνευσε μια θέση και ξαναστήσε την', 'Memorize a position and set it up again')} onClick={() => page !== 'memory' && setUiLater({ improvePage: 'memory' })}>
            <Brain aria-hidden />
            <span className="imp-lbl">{L('Μνήμη', 'Memory')}</span>
          </button>
          <button type="button" role="tab" aria-selected={page === 'radar'} aria-label={L('Ραντάρ', 'Radar')} title={L('Προφίλ δεξιοτήτων από τις παρτίδες ενός παίκτη', 'Skill profile from a player’s games')} onClick={() => page !== 'radar' && setUiLater({ improvePage: 'radar' })}>
            <RadarIcon aria-hidden />
            <span className="imp-lbl">{L('Ραντάρ', 'Radar')}</span>
          </button>
        </div>
        <div className="imp-slot" ref={setSlot} />
      </nav>
      <div className="improve-body">
        {SECTIONS.filter((s) => visited.current.has(s)).map((s) => (
          <div key={s} className={`improve-page${s === page ? ' on' : ''}`} data-guide={`page-${s}`} role="tabpanel" aria-label={sectionName(s)}>
            {s === 'strategy' ? (
              <div className="subpages">
                <div className="subpages-body">
                  <GameLessons active={active && s === page} />
                </div>
              </div>
            ) : s === 'endgame' ? (
              <EndgamePage tab={tab} active={active && s === page} />
            ) : (
              <TacticsWindow tab={tab} active={active && s === page} section={s} slot={s === page ? slot : null} />
            )}
          </div>
        ))}
        {visited.current.has('coords') && (
          <div className={`improve-page${page === 'coords' ? ' on' : ''}`} role="tabpanel" aria-label={L('Συντεταγμένες', 'Coordinates')}>
            <Coordinates active={active && page === 'coords'} />
          </div>
        )}
        {visited.current.has('memory') && (
          <div className={`improve-page${page === 'memory' ? ' on' : ''}`} role="tabpanel" aria-label={L('Μνήμη', 'Memory')}>
            <Memory active={active && page === 'memory'} />
          </div>
        )}
        {visited.current.has('radar') && (
          <div className={`improve-page${page === 'radar' ? ' on' : ''}`} role="tabpanel" aria-label={L('Ραντάρ', 'Radar')}>
            <Radar active={active && page === 'radar'} />
          </div>
        )}
      </div>
    </div>
  );
}

type EndgameView = 'course' | 'play';

/**
 * Φινάλε, σε δύο μέρη: (α) τα μαθήματα, από τα βασικά ματ ως τις μελέτες, που τα βλέπεις σαν σχολιασμένες παρτίδες
 * (προεπιλογή)· (β) το παιχνίδι εναντίον του υπολογιστή («Παίξε τη θέση»), με πρόσβαση και στις ασκήσεις των
 * συλλογών. Κάθε μέρος μένει φορτωμένο αφού ανοίξει.
 */
function EndgamePage({ tab, active }: { tab: TacticsTab; active: boolean }) {
  const saved = useApp((s) => (s.settings?.ui as Record<string, unknown> | undefined)?.endgameView);
  const view: EndgameView = saved === 'play' ? 'play' : 'course';
  // οι ασκήσεις των συλλογών (η παλιά σελίδα των Φινάλε), μέσα στο μέρος του παιχνιδιού
  const [exercises, setExercises] = useState(false);
  const visited = useRef(new Set<string>());
  visited.current.add(view === 'play' && exercises ? 'exercises' : view);
  return (
    <div className="subpages with-switch">
      <div className="subpages-switch" data-guide="endgame" role="tablist" aria-label={L('Φινάλε', 'Endgames')}>
        <button type="button" role="tab" aria-selected={view === 'course'} className={view === 'course' ? 'on' : ''} onClick={() => setUiLater({ endgameView: 'course' })}>
          <GraduationCap size={15} aria-hidden />
          {L('Μαθήματα φινάλε', 'Endgame lessons')}
        </button>
        <button type="button" role="tab" aria-selected={view === 'play'} className={view === 'play' ? 'on' : ''} onClick={() => (view === 'play' ? setExercises(false) : setUiLater({ endgameView: 'play' }))}>
          <Swords size={15} aria-hidden />
          {L('Παιχνίδι εναντίον του υπολογιστή', 'Play against the computer')}
        </button>
        {view === 'play' && exercises && (
          <button type="button" className="subpages-back" onClick={() => setExercises(false)}>
            <ArrowLeft size={15} aria-hidden />
            {L('Πίσω στις θέσεις', 'Back to the positions')}
          </button>
        )}
      </div>
      {visited.current.has('course') && (
        <div className="subpages-body" hidden={view !== 'course'}>
          <EndgameCourse active={active && view === 'course'} />
        </div>
      )}
      {visited.current.has('play') && (
        <div className="subpages-body" hidden={view !== 'play' || exercises}>
          <EndgamePlay active={active && view === 'play' && !exercises} onExercises={() => setExercises(true)} />
        </div>
      )}
      {visited.current.has('exercises') && (
        <div className="subpages-body" hidden={view !== 'play' || !exercises}>
          <TacticsWindow tab={tab} active={active && view === 'play' && exercises} section="endgame" />
        </div>
      )}
    </div>
  );
}
