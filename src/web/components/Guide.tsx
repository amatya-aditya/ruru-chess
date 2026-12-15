/**
 * New user guide: small popovers next to buttons and pages the first time each section of the app
 * opens (Databases, Friends, Board, Train, Openings, Bots, Play with Friend, Shared Analysis,
 * Watch Live, Opponent Prep, OTB Tournaments, Books). Targets have `data-guide="…"`; a tip only
 * appears when its target is visible (active tab, no open dialog). Seen tips are saved in settings
 * (`ui.guide`); clicking "?" in the top bar resets and shows them again.
 */
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { L } from '../i18n.ts';
import { useApp } from '../store.ts';
import { setUiLater } from '../tactics/store.ts';

interface Step {
  /** where it points: the first visible selector */
  at: string[];
  title: () => string;
  text: () => string;
}

interface Topic {
  id: string;
  /** when active: while this element is visible */
  when: string;
  steps: Step[];
}

export interface GuideState {
  seen?: string[];
  off?: boolean;
}

const g = (name: string) => `[data-guide="${name}"]`;

const TOPICS: Topic[] = [
  {
    id: 'welcome',
    when: g('new-db'),
    steps: [
      {
        at: [g('new-db')],
        title: () => L('Καλώς ήρθες στο Ruru!', 'Welcome to Ruru!'),
        text: () =>
          L(
            'Ξεκίνα από εδώ: η «Νέα βάση» φτιάχνει μια νέα τοπική βάση του Ruru στον υπολογιστή σου (όχι αρχείο ChessBase), π.χ. για τις παρτίδες ή το ρεπερτόριό σου. Έτοιμα αρχεία (PGN, .cbh, .cbv, .si4, .si5) ανοίγουν με το «Άνοιγμα αρχείου».',
            'Start here: “New database” creates a new local Ruru database on your computer (not a ChessBase file), e.g. for your games or repertoire. Existing files (PGN, .cbh, .cbv, .si4, .si5) open with “Open file”.',
          ),
      },
      {
        at: [g('new-game')],
        title: () => L('Νέα παρτίδα', 'New game'),
        text: () =>
          L(
            'Ανοίγει μια άδεια σκακιέρα: παίζεις ή αναλύεις κινήσεις, με τη μηχανή αν θέλεις, και στο τέλος την αποθηκεύεις σε όποια βάση θέλεις.',
            'Opens an empty board: play or analyse moves, with the engine if you like, and save the game to any database when you are done.',
          ),
      },
      {
        at: [g('quick-search')],
        title: () => L('Γρήγορη αναζήτηση', 'Quick search'),
        text: () =>
          L(
            'Ψάχνεις παίκτη, άνοιγμα ή θέση ταυτόχρονα σε όλες τις βάσεις σου και ανοίγεις κατευθείαν τις παρτίδες.',
            'Search for a player, opening or position across all your databases at once and jump straight to the games.',
          ),
      },
      {
        at: [g('friends'), g('friends-toggle')],
        title: () => L('Φίλοι και ομάδες', 'Friends & teams'),
        text: () =>
          L(
            'Φτιάξε προαιρετικό λογαριασμό (χωρίς email/κωδικό, 16+) για μόνιμη λίστα φίλων και ομάδες μελέτης: βλέπεις ποιος είναι online, κάνετε chat, μοιράζεστε αρχεία PGN και στέλνετε προσκλήσεις με ένα κλικ για παιχνίδι ή κοινή ανάλυση.',
            'Create an optional account (no email/password, 16+) for a permanent friends list and study teams: see who is online, chat, share PGN files and send one-click invites to play or analyse together.',
          ),
      },
      {
        at: [g('tab-tactics')],
        title: () => L('Όλες οι λειτουργίες', 'All features'),
        text: () =>
          L(
            'Στις πάνω καρτέλες βρίσκεις Βελτίωση, Bots, Βιβλία, Παίξε με φίλο, Κοινή ανάλυση, Ζωντανά, Προετοιμασία και Τουρνουά OTB. Την πρώτη φορά που ανοίγεις καθεμία, θα σου δείξω με δυο λόγια τι κάνει.',
            'In the top tabs you will find Improve, Bots, Books, Play a friend, Shared analysis, Watch Live, Prepare and OTB Tournaments. The first time you open each one, a short note will explain it.',
          ),
      },
    ],
  },
  {
    id: 'improve',
    when: g('improve'),
    steps: [
      {
        at: [g('improve')],
        title: () => L('Βελτίωση', 'Improve'),
        text: () =>
          L(
            'Τακτικά για να ακονίσεις το μάτι σου (μαζί με τις Συντεταγμένες για τα τετράγωνα), Ανοίγματα για εκπαίδευση ρεπερτορίου, Φινάλε για να τα μάθεις και να τα εξασκήσεις, και Στρατηγικά για τα σχέδια των μεγάλων παικτών. Διάλεξε από εδώ.',
            'Tactics to sharpen your eye (including Coordinates for the board squares), Openings for repertoire training, Endgames to learn and practise them, and Strategy for the plans of great players. Pick one here.',
          ),
      },
    ],
  },
  {
    id: 'openings',
    when: g('page-openings'),
    steps: [
      {
        at: [g('openings'), g('nav-openings')],
        title: () => L('Ανοίγματα', 'Openings'),
        text: () =>
          L(
            'Εκπαίδευση ρεπερτορίου με τυχαίες γραμμές, συστηματικό πέρασμα υποβαριάντων και επανάληψη κατά διαστήματα πάνω στις δικές σου βάσεις ή μελέτες Lichess.',
            'Repertoire training with random lines, systematic subvariation branches, and spaced repetition on your own databases or Lichess studies.',
          ),
      },
    ],
  },
  {
    // fresh install: puzzle download appears before the levels
    id: 'puzzles',
    when: `${g('page-tactics')} ${g('puzzles')}`,
    steps: [
      {
        at: [`${g('page-tactics')} ${g('puzzles')}`],
        title: () => L('Τακτικά: πρώτα οι γρίφοι', 'Tactics: first, the puzzles'),
        text: () =>
          L(
            'Οι γρίφοι κατεβαίνουν μία φορά, την πρώτη. Το «Προτεινόμενο» είναι ήδη επιλεγμένο: πάτα «Λήψη και εισαγωγή» και, μόλις τελειώσει, διαλέγεις επίπεδο και ξεκινάς.',
            'Puzzles are downloaded once, the first time. “Recommended” is already selected: press “Download and import”, and when it is done, pick a level and start.',
          ),
      },
    ],
  },
  {
    id: 'tactics',
    when: `${g('page-tactics')} ${g('levels')}`,
    steps: [
      {
        at: [`${g('page-tactics')} ${g('levels')}`],
        title: () => L('Τακτικά', 'Tactics'),
        text: () =>
          L(
            'Γρίφοι για κάθε επίπεδο: διάλεξε από «Πολύ εύκολο» ως «Πολύ δύσκολο» και πάτα «Έναρξη». Αν δεν ξέρεις τι να διαλέξεις, το «Στάνταρ» δίνει απλά τακτικά στα μέτρα σου.',
            'Puzzles for every level: choose from “Easiest” to “Hardest” and press “Start”. Not sure? “Standard” gives plain tactics that match your rating.',
          ),
      },
    ],
  },
  {
    id: 'endgame',
    when: g('page-endgame'),
    steps: [
      {
        at: [g('endgame'), g('nav-endgame')],
        title: () => L('Φινάλε σε δύο στάδια', 'Endgames in two stages'),
        text: () =>
          L(
            '1. Μαθήματα: από τα βασικά ματ ως τις μελέτες, τα βλέπεις βήμα βήμα σαν σχολιασμένη παρτίδα.\n2. Εξάσκηση: παίζεις τη θέση εναντίον του υπολογιστή, για να κερδίσεις ή να κρατήσεις την ισοπαλία.',
            '1. Lessons: from the basic mates to studies, shown step by step like an annotated game.\n2. Practice: play the position against the computer to win it or hold the draw.',
          ),
      },
    ],
  },
  {
    id: 'strategy',
    when: g('page-strategy'),
    steps: [
      {
        at: [g('nav-strategy')],
        title: () => L('Στρατηγικά', 'Strategy'),
        text: () =>
          L(
            'Στη στρατηγική σπάνια υπάρχει μία, αντικειμενικά καλύτερη κίνηση, γι’ αυτό οι ασκήσεις δεν της ταιριάζουν. Τη μαθαίνεις λοιπόν από σχολιασμένες παρτίδες μεγάλων παικτών του παρελθόντος, με ερωτήσεις στα κρίσιμα σημεία.',
            'In strategy there is rarely one objectively best move, so exercises suit it poorly. Instead, you learn it from annotated games of great players of the past, with questions at the key moments.',
          ),
      },
    ],
  },
  {
    id: 'bots',
    when: g('bots'),
    steps: [
      {
        at: [g('bots')],
        title: () => L('Παίξε με bots', 'Play bots'),
        text: () =>
          L(
            'Διάλεξε αντίπαλο στο επίπεδο που θέλεις, από αρχάριο ως πολύ δυνατό, και τον ρυθμό του παιχνιδιού. Ιδανικό για να δοκιμάσεις όσα μαθαίνεις.',
            'Pick an opponent at the level you want, from beginner to very strong, and the time control. A good way to try out what you learn.',
          ),
      },
    ],
  },
  {
    id: 'friend',
    when: g('friend'),
    steps: [
      {
        at: [g('friend')],
        title: () => L('Παίξε με φίλο', 'Play a friend'),
        text: () =>
          L(
            'Διάλεξε χρώμα και ρολόι και φτιάξε ένα link. Ο φίλος σου παίζει από τον browser (υπολογιστή ή κινητό) χωρίς Ruru και χωρίς λογαριασμό, ή προσκάλεσέ τον κατευθείαν από τη λίστα Φίλων. Υποστηρίζει premove, takeback, chat και Owl Emotes, και στο τέλος κάνετε ρεβάνς ή Κοινή ανάλυση με ένα κλικ.',
            'Pick colour and clock to create a link. Your friend plays right from their browser (computer or phone) with no Ruru and no account, or invite them straight from your Friends list. Includes premove, takeback, chat and Owl Emotes, and afterwards you can rematch or jump into Shared analysis in one click.',
          ),
      },
    ],
  },
  {
    id: 'share',
    when: g('share'),
    steps: [
      {
        at: [g('share')],
        title: () => L('Κοινή ανάλυση', 'Shared analysis'),
        text: () =>
          L(
            'Αναλύστε μαζί μια παρτίδα, ζωντανά, με ένα link. Ο άλλος μπαίνει από τον browser του χωρίς λογαριασμό και βλέπει σε πραγματικό χρόνο κινήσεις, βαριάντες, βέλη, σχόλια και τη μηχανή σου. Υποστηρίζει κρυπτογραφημένο ήχο, πολλές κάμερες, Χεράκι (Raise Hand), chat, Owl Emotes και συγχρονισμένο βίντεο (YouTube, Twitch, Kick).',
            'Analyse a game together, live, with a link. Your guest joins from their browser with no account and sees moves, variations, arrows, comments and your engine in real time. Includes encrypted voice, multiple cameras, Raise Hand, chat, Owl Emotes and synced video (YouTube, Twitch, Kick).',
          ),
      },
    ],
  },
  {
    id: 'watch',
    when: g('watch'),
    steps: [
      {
        at: [g('watch')],
        title: () => L('Ζωντανά τουρνουά', 'Watch Live'),
        text: () =>
          L(
            'Παρακολούθησε ζωντανές παρτίδες από μεγάλα τουρνουά σε όλο τον κόσμο, με πραγματικά ρολόγια. Άνοιξε οποιαδήποτε παρτίδα για δική σου ανάλυση με Stockfish, αποθήκευσέ τη στη βάση σου ή ξεκίνα με ένα κλικ Κοινή ανάλυση με φίλους.',
            'Follow live games from major tournaments worldwide with real clocks. Open any game for local Stockfish analysis, save it to your database, or launch a Shared analysis with friends in one click.',
          ),
      },
    ],
  },
  {
    id: 'prep',
    when: g('prep'),
    steps: [
      {
        at: [g('prep')],
        title: () => L('Προετοιμασία για αντίπαλο', 'Prepare for opponent'),
        text: () =>
          L(
            'Φτιάξε φάκελο αντιπάλου συνδυάζοντας τοπικές βάσεις (FIDE/OTB) με προφίλ Lichess και Chess.com. Δες σκορ με λευκά και μαύρα, Elo και δέντρο ανοιγμάτων με διαδραστική σκακιέρα για να βρεις τι παίζει και πού δυσκολεύεται.',
            'Build an opponent dossier combining local databases (FIDE/OTB) with Lichess and Chess.com profiles. See White and Black scores, Elo, and an opening tree with an interactive board to spot what they play and where they struggle.',
          ),
      },
    ],
  },
  {
    id: 'otb',
    when: g('otb'),
    steps: [
      {
        at: [g('otb')],
        title: () => L('Τουρνουά OTB', 'OTB Tournaments'),
        text: () =>
          L(
            'Βρες τουρνουά OTB με φίλτρα, παράβολα και προσφορές, ή φόρτωσε αρχείο .xlsx από το Chess-Results για scouting αντιπάλων και Προετοιμασία με ένα κλικ. Επιβεβαίωνε πάντα ημερομηνίες, παράβολα και όρους στην επίσημη προκήρυξη.',
            'Find OTB tournaments with filters, entry fees and offers, or load a Chess-Results .xlsx file for opponent scouting and one-click Prepare. Always verify dates, fees and conditions in the official tournament announcement.',
          ),
      },
    ],
  },
  {
    id: 'books',
    when: g('books'),
    steps: [
      {
        at: [g('books')],
        title: () => L('Βιβλία', 'Books'),
        text: () =>
          L(
            'Δύο τρόποι για τα σκακιστικά σου βιβλία. «Μελέτη με PDF»: το βιβλίο δίπλα στη σκακιέρα, για κάθε PDF (ψηφιακό ή σκαναρισμένο), με τα διαγράμματα σε ένα κλικ και την «Εισαγωγή σελίδων». «Βιβλίο σε βάση»: όλο το βιβλίο (PDF ή EPUB) γίνεται βάση, κάθε παρτίδα με τις βαριάντες και τα σχόλιά της· καλύτερα με ψηφιακά PDF και EPUB χωρίς DRM, πειραματικά με σκαναρισμένα.',
            'Two ways to use your chess books. “Study a PDF”: the book next to the board, for any PDF (digital or scanned), with one-click diagrams and “Import pages”. “Book to database”: the whole book (PDF or EPUB) becomes a database, every game with its variations and comments; best with digital PDFs and DRM-free EPUBs, experimental with scanned ones.',
          ),
      },
    ],
  },
  {
    id: 'board',
    when: g('board-tools'),
    steps: [
      {
        at: [g('board-tools')],
        title: () => L('Σκακιέρα & εργαλεία ανάλυσης', 'Board & analysis tools'),
        text: () =>
          L(
            'Από εδώ στήνεις θέση, κάνεις «Εκπαίδευση», ξεκινάς «Κοινή ανάλυση» ή ανοίγεις Βίντεο, PDF και Απόκομμα οθόνης. Κάτω έχεις Stockfish, Αναφορά και Πλήρη ανάλυση με Ruru Coach, ενώ από το μενού «Προβολή» βάζεις και τις κινήσεις κάτω από τη σκακιέρα.',
            'From here you can set up a position, use “Training”, start “Shared analysis”, or open Video, PDF and Screen Snip. Below you have Stockfish, Reference and Full analysis with Ruru Coach, and from the “View” menu you can also place moves below the board.',
          ),
      },
    ],
  },
];

/**
 * First selector element visible on screen. With `onTop` (for targets), also checks that it is not clipped
 * by an overflow parent or covered: at its center point is either itself (or our popover).
 */
function shown(sel: string, onTop = false): Element | null {
  for (const el of document.querySelectorAll(sel)) {
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight)) continue;
    if (onTop) {
      const x = Math.min(window.innerWidth - 1, Math.max(0, r.left + r.width / 2));
      const y = Math.min(window.innerHeight - 1, Math.max(0, r.top + Math.min(r.height / 2, 12)));
      const hit = document.elementFromPoint(x, y);
      if (!hit || !(el.contains(hit) || hit.closest('.guide-pop'))) continue;
    }
    return el;
  }
  return null;
}

const WIDTH = 320;
const GAP = 12;

interface Place {
  key: string;
  topic: Topic;
  step: number;
  /** target selector: the popover stays anchored to it while visible */
  sel: string;
  /** highlight box around the target */
  ring: { left: number; top: number; width: number; height: number };
  left: number;
  /** below the target (top) or above it (bottom) */
  top?: number;
  bottom?: number;
  arrow: number;
}

/** Target bounding box on screen; for full-width block headings, only their text bounds. */
function rectOf(el: Element): DOMRect {
  if (getComputedStyle(el).display !== 'block') return el.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(el);
  const r = range.getBoundingClientRect();
  return r.width > 0 ? r : el.getBoundingClientRect();
}

function placeAt(topic: Topic, step: number, sel: string, el: Element): Place {
  const r = rectOf(el);
  const below = r.bottom + GAP + 220 < window.innerHeight || r.top < 240;
  const left = Math.max(8, Math.min(window.innerWidth - WIDTH - 8, r.left + r.width / 2 - WIDTH / 2));
  return {
    key: `${topic.id}:${step}:${sel}:${Math.round(r.left)}:${Math.round(r.top)}:${Math.round(r.width)}:${Math.round(r.height)}`,
    topic,
    step,
    sel,
    ring: { left: r.left - 4, top: r.top - 4, width: r.width + 8, height: r.height + 8 },
    left,
    ...(below ? { top: r.bottom + GAP } : { bottom: window.innerHeight - r.top + GAP }),
    arrow: Math.max(18, Math.min(WIDTH - 18, r.left + r.width / 2 - left)),
  };
}

export function Guide() {
  const state = (useApp((s) => (s.settings?.ui as Record<string, unknown> | undefined)?.guide) ?? {}) as GuideState;
  const seen = state.seen ?? [];
  const off = state.off === true;
  // current step for each multi-step topic (session-only)
  const steps = useRef(new Map<string, number>());
  const [place, setPlace] = useState<Place | null>(null);
  const [bump, setBump] = useState(0);
  const current = useRef<Place | null>(null);
  current.current = place;

  const finish = (topic: Topic) => {
    steps.current.delete(topic.id);
    current.current = null;
    setPlace(null);
    const ui = (useApp.getState().settings?.ui as Record<string, unknown> | undefined) ?? {};
    const now = (ui.guide ?? {}) as GuideState;
    setUiLater({ guide: { ...now, seen: [...new Set([...(now.seen ?? []), topic.id])] } });
  };
  const advance = (topic: Topic, step: number) => {
    if (step >= topic.steps.length - 1) return finish(topic);
    steps.current.set(topic.id, step + 1);
    current.current = null;
    setPlace(null);
    setBump((b) => b + 1);
  };

  useEffect(() => {
    if (off) {
      steps.current.clear();
      setPlace(null);
      return;
    }
    const tick = () => {
      // do not show over dialogs (the topic resumes once they close)
      if (shown('.modal-backdrop, .win-backdrop')) {
        current.current = null;
        return setPlace(null);
      }
      // keep the visible popover anchored to its target; if it disappeared on the last step, the user moved on
      const was = current.current;
      if (was && !seen.includes(was.topic.id)) {
        const el = shown(was.topic.when) && shown(was.sel, true);
        if (el) return setPlace((p) => (p?.key === placeAt(was.topic, was.step, was.sel, el).key ? p : placeAt(was.topic, was.step, was.sel, el)));
        if (was.step === was.topic.steps.length - 1) return finish(was.topic);
      }
      for (const topic of TOPICS) {
        if (seen.includes(topic.id) || !shown(topic.when)) continue;
        const k = steps.current.get(topic.id) ?? 0;
        for (const sel of topic.steps[k].at) {
          const el = shown(sel, true);
          if (el) return setPlace(placeAt(topic, k, sel, el));
        }
      }
      setPlace(null);
    };
    tick();
    const timer = setInterval(tick, 400);
    window.addEventListener('resize', tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener('resize', tick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [off, seen.join('|'), bump]);

  // clicking the target itself (e.g. "New database"): step completed
  const placeKey = place ? `${place.topic.id}:${place.step}:${place.sel}` : '';
  useEffect(() => {
    const p = current.current;
    const el = p && shown(p.sel, true);
    if (!p || !el) return;
    const fn = () => advance(p.topic, p.step);
    el.addEventListener('click', fn, true);
    return () => el.removeEventListener('click', fn, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey]);

  if (!place) return null;
  const { topic, step } = place;
  const s = topic.steps[step];
  const last = step === topic.steps.length - 1;
  return (
    <>
      <div className="guide-ring" style={place.ring} aria-hidden />
      <div
        className={`guide-pop ${place.top !== undefined ? 'below' : 'above'}`}
        style={{ left: place.left, top: place.top, bottom: place.bottom, width: WIDTH, ['--arrow' as string]: `${place.arrow}px` }}
        role="dialog"
        aria-label={s.title()}
      >
        <button className="guide-x" onClick={() => finish(topic)} aria-label={L('Κλείσιμο', 'Close')} title={L('Κλείσιμο', 'Close')}>
          <X size={14} />
        </button>
        <b className="guide-title">{s.title()}</b>
        <p className="guide-text">{s.text()}</p>
        <div className="guide-foot">
          <button
            className="guide-off"
            title={L('Κλείνει όλο τον οδηγό. Το «?» πάνω δεξιά τον ξανανοίγει όποτε θέλεις', 'Skips the entire tutorial. Click “?” at the top right to restart anytime')}
            onClick={() => setUiLater({ guide: { ...state, off: true } })}
          >
            {L('Παράλειψη οδηγού', 'Skip tutorial')}
          </button>
          {topic.steps.length > 1 && (
            <span className="faint tnum">
              {step + 1} / {topic.steps.length}
            </span>
          )}
          <button className="primary" onClick={() => advance(topic, step)}>
            {last ? L('Κατάλαβα', 'Got it') : L('Επόμενο', 'Next')}
          </button>
        </div>
      </div>
    </>
  );
}

/** Top bar "?": restart tips from the beginning. */
export function restartGuide(): void {
  setUiLater({ guide: { seen: [], off: false } });
}
