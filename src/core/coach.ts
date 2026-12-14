/**
 * «Εγκέφαλος προπονητή» της πλήρους ανάλυσης: 1–2 φυσικές προτάσεις για κάθε κίνηση (ελληνικά και αγγλικά), μόνο από
 * γεγονότα που ελέγχονται πάνω στη θέση (επιθέσεις, ευθυγραμμίσεις, υλικό, πιόνια) και στις γραμμές της μηχανής.
 * Χωρίς LLM και χωρίς μαντεψιές: κάθε τακτικός ισχυρισμός (πιρούνι, σούβλα, κρεμασμένο κομμάτι, κέρδος υλικού)
 * επιβεβαιώνεται και στατικά και από το υλικό που πράγματι αλλάζει χέρια στη γραμμή της μηχανής.
 *
 * Δεν φλυαρεί: τα «συνηθισμένα» θέματα (ανάπτυξη, στήλη, αναπλήρωση…) ξεκουράζονται `COOLDOWN` κινήσεις του ίδιου
 * παίκτη πριν ξαναειπωθούν (με άλλη διατύπωση), και μια ήσυχη καλή κίνηση χωρίς κάτι νέο μένει χωρίς σχόλιο (η
 * κατηγορία της φαίνεται ήδη στην κεφαλίδα).
 *
 * Οι κινήσεις μέσα στο κείμενο γράφονται ως ⟨SAN⟩ (π.χ. «το ⟨Bc4⟩»): το περιβάλλον τις δείχνει στη σημειογραφία του
 * χρήστη με το `coachSegments`, και το `coachPlain` τις αφήνει ως απλό κείμενο.
 */
import { BISHOP, F_CAPTURE, F_CASTLE, F_EP, KING, KNIGHT, NULL_MOVE, PAWN, Position, QUEEN, ROOK, movePromo, moveFrom, moveTo, squareName } from './chess.ts';
import type { OpeningInfo } from './eco.ts';
import type { MoveClass, Phase, Text } from './review.ts';

export interface CoachEval {
  cp: number | null;
  mate: number | null;
}

export interface CoachInput {
  /** η θέση πριν από την κίνηση */
  fen: string;
  /** η κίνηση που παίχτηκε (UCI) */
  uci: string;
  cls: MoveClass;
  /** η καλύτερη γραμμή από τη θέση πριν από την κίνηση (UCI· κενή αν δεν είναι γνωστή) */
  best: string[];
  /** η καλύτερη γραμμή του αντιπάλου μετά την κίνηση (UCI) */
  reply: string[];
  /** αξιολογήσεις πριν και μετά την κίνηση, από την πλευρά των λευκών */
  before: CoachEval;
  after: CoachEval;
  /** η προηγούμενη κίνηση της παρτίδας (του αντιπάλου): UCI, αν ήταν αιχμαλωσία, σύμβολο της ανάλυσης (2 ?, 4 ??) */
  prev?: { uci: string; capture: boolean; nag: number } | null;
  /** η θέση πριν από την προηγούμενη κίνηση (για το «η απειλή που μόλις έστησε το …») */
  prevFen?: string | null;
  /**
   * το «νήμα» της παρτίδας: οι αξιολογήσεις (από την πλευρά των λευκών, εκατοστά στο [-1000, 1000]) μετά από τις
   * προηγούμενες κινήσεις του ίδιου παίκτη, η παλαιότερη πρώτη
   */
  trend?: number[];
  phase: Phase;
  /** 1 = η 1η ημικίνηση */
  ply: number;
  /** το άνοιγμα της θεωρίας, και αν αυτή είναι η τελευταία κίνηση θεωρίας / η πρώτη εκτός θεωρίας */
  opening?: OpeningInfo | null;
  lastBook?: boolean;
  firstOutOfBook?: boolean;
  /** «Θυσία (−3) που κερδίζει», «Η μόνη κίνηση που κερδίζει» (από την ταξινόμηση) */
  reason?: Text | null;
  /**
   * η πλευρά του χρήστη (0 λευκά, 1 μαύρα) όταν η παρτίδα είναι δική του: οι κινήσεις του αντιπάλου σχολιάζονται σε
   * τρίτο πρόσωπο («ο αντίπαλός σου») και οι δικές του σε δεύτερο. Χωρίς αυτήν όλα σε δεύτερο πρόσωπο, όπως πριν.
   */
  me?: number | null;
}

/** Ποιος έπαιξε την κίνηση για τον χρήστη: δικιά του, του αντιπάλου του ή άγνωστο (όχι δική του παρτίδα). */
type Who = 'mine' | 'theirs' | null;

// ---------------------------------------------------------------------------
// ονόματα

type Gender = 'm' | 'f' | 'n';
interface PieceName {
  nom: string;
  /** αιτιατική με άρθρο */
  acc: string;
  /** χωρίς άρθρο («δωρεάν ίππο») */
  bare: string;
  /** «σε» + αιτιατική («στον ίππο») */
  sto: string;
  g: Gender;
  en: string;
}
const NAMES: PieceName[] = [
  { nom: '', acc: '', bare: '', sto: '', g: 'n', en: '' },
  { nom: 'το πιόνι', acc: 'το πιόνι', bare: 'πιόνι', sto: 'στο πιόνι', g: 'n', en: 'pawn' },
  { nom: 'ο ίππος', acc: 'τον ίππο', bare: 'ίππο', sto: 'στον ίππο', g: 'm', en: 'knight' },
  { nom: 'ο αξιωματικός', acc: 'τον αξιωματικό', bare: 'αξιωματικό', sto: 'στον αξιωματικό', g: 'm', en: 'bishop' },
  { nom: 'ο πύργος', acc: 'τον πύργο', bare: 'πύργο', sto: 'στον πύργο', g: 'm', en: 'rook' },
  { nom: 'η βασίλισσα', acc: 'τη βασίλισσα', bare: 'βασίλισσα', sto: 'στη βασίλισσα', g: 'f', en: 'queen' },
  { nom: 'ο βασιλιάς', acc: 'τον βασιλιά', bare: 'βασιλιά', sto: 'στον βασιλιά', g: 'm', en: 'king' },
];
/** αντωνυμίες: αιτιατική («τον / την / το κερδίζει»), γενική («πίσω του / της»), κατάληξη επιθέτου στην αιτιατική */
const PRON: Record<Gender, string> = { m: 'τον', f: 'την', n: 'το' };
const GEN: Record<Gender, string> = { m: 'του', f: 'της', n: 'του' };
const ADJ: Record<Gender, string> = { m: 'ο', f: 'η', n: 'ο' };

const VAL = [0, 1, 3, 3, 5, 9, 100];
const DIAG = [15, 17, -15, -17];
const ORTH = [1, -1, 16, -16];
const FILES = 'abcdefgh';

const san = (s: string) => `⟨${s}⟩`;
const lcFirst = (s: string) => s.charAt(0).toLocaleLowerCase() + s.slice(1);
const ucFirst = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);
const file = (sq: number) => sq & 7;
const rank = (sq: number) => sq >> 4;

/** Το κείμενο σε κομμάτια: απλό κείμενο και κινήσεις (SAN), για εμφάνιση στη σημειογραφία του χρήστη. */
export function coachSegments(s: string): Array<{ text: string } | { san: string }> {
  const out: Array<{ text: string } | { san: string }> = [];
  s.split(/⟨([^⟩]+)⟩/).forEach((p, i) => {
    if (i % 2) out.push({ san: p });
    else if (p) out.push({ text: p });
  });
  return out;
}

/** Το κείμενο χωρίς τα σημάδια των κινήσεων (με προαιρετική μορφοποίηση των SAN). */
export function coachPlain(s: string, fmt: (san: string) => string = (x) => x): string {
  return s.replace(/⟨([^⟩]+)⟩/g, (_, x: string) => fmt(x));
}

/**
 * Πώς στέκεται η θέση για τον παίκτη (`pov`: 1 λευκά, −1 μαύρα), με λέξεις: «ίση», «καθαρά καλύτερη», «χαμένη»…
 * Αντί για αριθμούς (μια κερδισμένη θέση μπορεί να βγει «+59,47»).
 */
export function evalBand(e: CoachEval, pov: number): Text {
  const v = e.mate !== null ? (e.mate === 0 ? 0 : Math.sign(pov * e.mate) * 10_000) : pov * (e.cp ?? 0);
  if (v >= 250) return { el: 'κερδισμένη', en: 'winning' };
  if (v >= 120) return { el: 'καθαρά καλύτερη', en: 'clearly better' };
  if (v >= 40) return { el: 'λίγο καλύτερη', en: 'slightly better' };
  if (v > -40) return { el: 'ίση', en: 'equal' };
  if (v > -120) return { el: 'λίγο χειρότερη', en: 'slightly worse' };
  if (v > -250) return { el: 'καθαρά χειρότερη', en: 'clearly worse' };
  return { el: 'χαμένη', en: 'lost' };
}

// ---------------------------------------------------------------------------
// η θέση

const typeAt = (pos: Position, sq: number) => pos.board[sq] & 7;
const colorAt = (pos: Position, sq: number) => pos.board[sq] >> 3;

function forEachPiece(pos: Position, color: number, fn: (sq: number, type: number) => void): void {
  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) {
      sq += 7;
      continue;
    }
    const p = pos.board[sq];
    if (p && p >> 3 === color) fn(sq, p & 7);
  }
}

/** Τα κομμάτια του `by` που χτυπούν το `sq` (χωρίς να λογαριάζονται καρφώματα). */
function attackers(pos: Position, sq: number, by: number): number[] {
  const out: number[] = [];
  forEachPiece(pos, by, (s) => {
    if (s !== sq && pos.pieceAttacks(s, sq)) out.push(s);
  });
  return out;
}

/** Η κατεύθυνση (0x88) από το `a` προς το `b` σε ευθεία ή διαγώνιο· 0 αν δεν είναι στην ίδια γραμμή. */
function direction(a: number, b: number): number {
  const df = file(b) - file(a);
  const dr = rank(b) - rank(a);
  if (!df && !dr) return 0;
  if (!df) return Math.sign(dr) * 16;
  if (!dr) return Math.sign(df);
  return Math.abs(df) === Math.abs(dr) ? Math.sign(dr) * 16 + Math.sign(df) : 0;
}

/** Κομμάτι καρφωμένο στον βασιλιά του: η κατεύθυνση από τον βασιλιά προς αυτό (0: όχι καρφωμένο). */
function pinDir(pos: Position, s: number): number {
  const c = colorAt(pos, s);
  const k = pos.kingSq[c];
  const d = direction(k, s);
  if (!d || typeAt(pos, s) === KING) return 0;
  for (let x = k + d; x !== s; x += d) if (pos.board[x]) return 0;
  const diag = DIAG.includes(d);
  for (let x = s + d; !(x & 0x88); x += d) {
    const p = pos.board[x];
    if (!p) continue;
    if (p >> 3 === c) return 0;
    const t = p & 7;
    return t === QUEEN || t === (diag ? BISHOP : ROOK) ? d : 0;
  }
  return 0;
}

/**
 * Τα κομμάτια του `c` που μπορούν πράγματι να ξαναπάρουν στο `sq`: όχι ένα καρφωμένο κομμάτι έξω από τη γραμμή του
 * καρφώματος, και ο βασιλιάς μόνο όταν το τετράγωνο το χτυπά ένα μόνο κομμάτι του αντιπάλου.
 */
function defenders(pos: Position, sq: number, c: number): number[] {
  const enemy = attackers(pos, sq, c ^ 1).length;
  return attackers(pos, sq, c).filter((s) => {
    if (typeAt(pos, s) === KING) return enemy <= 1;
    const d = pinDir(pos, s);
    return !d || direction(pos.kingSq[c], sq) === d;
  });
}

/**
 * Κομμάτι σε κίνδυνο: το χτυπά ο αντίπαλος και είτε δεν το υπερασπίζεται πραγματικά κανένα δικό του (`free`) είτε το
 * χτυπά φθηνότερο κομμάτι (`cheaper`).
 */
function danger(pos: Position, sq: number): 'free' | 'cheaper' | null {
  const c = colorAt(pos, sq);
  const att = attackers(pos, sq, c ^ 1);
  if (!att.length) return null;
  if (!defenders(pos, sq, c).length) return 'free';
  return att.some((s) => VAL[typeAt(pos, s)] < VAL[typeAt(pos, sq)]) ? 'cheaper' : null;
}

/** Υλικό του `color` μείον του αντιπάλου (πιόνι = 1, χωρίς τους βασιλιάδες). */
function material(pos: Position, color: number): number {
  let s = 0;
  for (let c = 0; c < 2; c++) forEachPiece(pos, c, (_, t) => (s += t === KING ? 0 : (c === color ? 1 : -1) * VAL[t]));
  return s;
}

/** Παίζει (σε αντίγραφο) τις κινήσεις όσο είναι νόμιμες: οι θέσεις και οι κωδικοί των κινήσεων. */
function play(pos: Position, uci: string[], max: number): { pos: Position[]; moves: number[] } {
  const p = pos.clone();
  const out: Position[] = [];
  const moves: number[] = [];
  for (const u of uci.slice(0, max)) {
    const m = p.parseUci(u);
    if (!m) break;
    p.makeMove(m);
    out.push(p.clone());
    moves.push(m);
  }
  return { pos: out, moves };
}

/** Η θέση με τη σειρά στον ίδιο παίκτη ξανά («τι θα έκανε αν ξαναέπαιζε»)· null όταν ο αντίπαλος έχει σαχ. */
function passTurn(pos: Position): Position | null {
  if (pos.inCheck()) return null;
  const p = pos.clone();
  p.makeMove(NULL_MOVE);
  return p;
}

/**
 * Πόσο υλικό κερδίζει ο παίκτης που παίζει στο `pos` με τη γραμμή. `gain`: μετρημένο μετά από απάντηση του αντιπάλου
 * (ζυγός αριθμός ημικινήσεων, ως 6), ώστε μια αιχμαλωσία που ξαναπαίρνεται να μη μετρά ως κέρδος. `loss`: μετρημένο
 * μετά από δική του κίνηση (3 ή 5 ημικινήσεις), ώστε να έχει την ευκαιρία να ξαναπάρει (αρνητικό = απώλεια).
 */
function swing(pos: Position, line: string[], at: 'gain' | 'loss'): number {
  const me = pos.turn;
  const r = play(pos, line, at === 'gain' ? 6 : 5);
  const n = r.pos.length;
  const k = at === 'gain' ? n - (n % 2) : n % 2 ? n : n - 1;
  if (k < 2) return 0;
  return material(r.pos[k - 1], me) - material(pos, me);
}

/**
 * Πιρούνι: το κομμάτι στο `sq` (που δεν κινδυνεύει το ίδιο) χτυπά ≥2 κομμάτια (όχι πιόνια) του αντιπάλου: τον βασιλιά,
 * πιο ακριβά ή ανυπεράσπιστα.
 */
function forkTargets(pos: Position, sq: number): number[] {
  // το κομμάτι που κάνει το πιρούνι πρέπει να στέκεται: αν απλώς τρώγεται, δεν είναι πιρούνι
  if (danger(pos, sq)) return [];
  const me = colorAt(pos, sq);
  const v = VAL[typeAt(pos, sq)];
  const out: number[] = [];
  forEachPiece(pos, me ^ 1, (s, t) => {
    if (t === PAWN || !pos.pieceAttacks(sq, s)) return;
    if (t === KING || VAL[t] > v || !defenders(pos, s, me ^ 1).length) out.push(s);
  });
  out.sort((a, b) => VAL[typeAt(pos, b)] - VAL[typeAt(pos, a)]);
  return out.length >= 2 ? out : [];
}

interface LineMotif {
  kind: 'pin' | 'skewer';
  front: number;
  back: number;
}

/**
 * Κάρφωμα / σούβλα από το κομμάτι γραμμής στο `sq`: στην ίδια ευθεία ένα κομμάτι του αντιπάλου και πίσω του άλλο.
 * Κάρφωμα: πίσω ο βασιλιάς ή (όταν καρφώνει πύργος / αξιωματικός) η βασίλισσα, μπροστά κομμάτι (όχι πιόνι) που δεν
 * μπορεί να πάρει αυτό που καρφώνει. Σούβλα: μπροστά ο βασιλιάς ή ακριβότερο κομμάτι, πίσω κομμάτι (όχι πιόνι).
 */
function lineMotif(pos: Position, sq: number): LineMotif | null {
  const t = typeAt(pos, sq);
  if (t !== BISHOP && t !== ROOK && t !== QUEEN) return null;
  const me = colorAt(pos, sq);
  const dirs = t === BISHOP ? DIAG : t === ROOK ? ORTH : [...DIAG, ...ORTH];
  const worth = (m: LineMotif) => VAL[typeAt(pos, m.front)] + VAL[typeAt(pos, m.back)];
  let found: LineMotif | null = null;
  for (const d of dirs) {
    let front = -1;
    for (let s = sq + d; !(s & 0x88); s += d) {
      if (!pos.board[s]) continue;
      if (colorAt(pos, s) === me) break;
      if (front < 0) {
        front = s;
        continue;
      }
      const tf = typeAt(pos, front);
      const tb = typeAt(pos, s);
      let m: LineMotif | null = null;
      if ((tb === KING || (tb === QUEEN && t !== QUEEN)) && tf !== PAWN && tf !== KING && !pos.pieceAttacks(front, sq)) m = { kind: 'pin', front, back: s };
      else if (tb !== PAWN && (tf === KING || VAL[tf] > VAL[tb])) m = { kind: 'skewer', front, back: s };
      if (m && (!found || worth(m) > worth(found))) found = m;
      break;
    }
  }
  return found;
}

/** Πιόνι του `by` μπορεί με ένα βήμα (ή διπλό από την αρχική του γραμμή) να χτυπήσει το `sq`. */
function pawnCanHit(pos: Position, sq: number, by: number): boolean {
  const dir = by === 0 ? 16 : -16;
  const pawn = PAWN | (by << 3);
  for (const side of [-1, 1]) {
    const t = sq - dir + side;
    if (t & 0x88 || pos.board[t]) continue;
    const p1 = t - dir;
    if (p1 & 0x88) continue;
    if (pos.board[p1] === pawn) return true;
    const p2 = p1 - dir;
    if (!pos.board[p1] && !(p2 & 0x88) && pos.board[p2] === pawn && rank(p2) === (by === 0 ? 1 : 6)) return true;
  }
  return false;
}

/**
 * Το κάρφωμα έχει ουσία: κερδίζει υλικό στη γραμμή της μηχανής, ή το καρφωμένο κομμάτι κινδυνεύει (το χτυπά φθηνότερο
 * κομμάτι ή περισσότερα απ' όσα το υπερασπίζονται) ή μπορεί να το χτυπήσει πιόνι στην επόμενη κίνηση.
 */
function pinBites(pos: Position, front: number, gain: number): boolean {
  if (gain >= 1) return true;
  const c = colorAt(pos, front);
  const att = attackers(pos, front, c ^ 1);
  if (att.some((s) => VAL[typeAt(pos, s)] < VAL[typeAt(pos, front)])) return true;
  if (att.length > defenders(pos, front, c).length) return true;
  return pawnCanHit(pos, front, c ^ 1);
}

/** Πόσα τετράγωνα «βλέπει» το κομμάτι στο `sq` (κενά ή του αντιπάλου): πόσο ενεργό είναι. */
function mobility(pos: Position, sq: number): number {
  const me = colorAt(pos, sq);
  let n = 0;
  for (let s = 0; s < 128; s++) {
    if (s & 0x88) {
      s += 7;
      continue;
    }
    if (s !== sq && (!pos.board[s] || colorAt(pos, s) !== me) && pos.pieceAttacks(sq, s)) n++;
  }
  return n;
}

/** Πόσα πιόνια του `color` έχει κάθε στήλη. */
function pawnFiles(pos: Position, color: number): number[] {
  const f = Array<number>(8).fill(0);
  forEachPiece(pos, color, (s, t) => {
    if (t === PAWN) f[file(s)]++;
  });
  return f;
}

/** Ελεύθερο πιόνι: κανένα πιόνι του αντιπάλου μπροστά του στην ίδια ή στις διπλανές στήλες. */
function passed(pos: Position, sq: number): boolean {
  const me = colorAt(pos, sq);
  const dir = me === 0 ? 1 : -1;
  for (let r = rank(sq) + dir; r >= 0 && r < 8; r += dir) {
    for (let f = Math.max(0, file(sq) - 1); f <= Math.min(7, file(sq) + 1); f++) {
      const p = pos.board[(r << 4) | f];
      if (p && (p & 7) === PAWN && p >> 3 !== me) return false;
    }
  }
  return true;
}

const queens = (pos: Position, color?: number) => {
  let n = 0;
  for (let c = 0; c < 2; c++) if (color === undefined || c === color) forEachPiece(pos, c, (_, t) => (n += t === QUEEN ? 1 : 0));
  return n;
};

/**
 * Ανακαλυπτική επίθεση: η κίνηση άδειασε τη γραμμή ενός άλλου δικού του κομματιού γραμμής, που τώρα χτυπά τον βασιλιά
 * (ανακαλυπτικό σαχ) ή κομμάτι πιο ακριβό / ανυπεράσπιστο. `before` / `after`: οι θέσεις πριν και μετά την κίνηση.
 */
function discovered(before: Position, move: number, after: Position): { from: number; target: number } | null {
  if (move & F_CASTLE) return null;
  const me = before.turn;
  const vacated = moveFrom(move);
  const to = moveTo(move);
  let found: { from: number; target: number } | null = null;
  forEachPiece(after, me, (s, t) => {
    if (s === to || (t !== BISHOP && t !== ROOK && t !== QUEEN)) return;
    const d = direction(s, vacated);
    if (!d) return;
    forEachPiece(after, me ^ 1, (x, tx) => {
      if (direction(s, x) !== d || before.pieceAttacks(s, x) || !after.pieceAttacks(s, x)) return;
      if (tx !== KING && VAL[tx] <= VAL[t] && defenders(after, x, me ^ 1).length) return;
      if (!found || tx === KING || VAL[tx] > VAL[typeAt(after, found.target)]) found = { from: s, target: x };
    });
  });
  return found;
}

/**
 * Παγιδευμένο κομμάτι (του παίκτη που παίζει στο `pos`): κινδυνεύει εκεί που είναι, και κάθε τετράγωνο που μπορεί να
 * πάει είναι κι αυτό χτυπημένο (εκτός αν γλιτώνει παίρνοντας κάτι ίσης ή μεγαλύτερης αξίας).
 */
function trapped(pos: Position, sq: number): boolean {
  const t = typeAt(pos, sq);
  const v = VAL[t];
  if (v < 3 || t === KING || colorAt(pos, sq) !== pos.turn || danger(pos, sq) === null) return false;
  for (const mv of pos.legalMoves()) {
    if (moveFrom(mv) !== sq) continue;
    if (mv & F_CAPTURE && VAL[typeAt(pos, moveTo(mv))] >= v) return false;
    const p = pos.clone();
    p.makeMove(mv);
    if (danger(p, moveTo(mv)) === null) return false;
  }
  return true;
}

/** Απειλή του παίκτη που παίζει στο `pos`: ματ σε 1, πιρούνι σε ασφαλές τετράγωνο, ή κέρδος κομματιού. */
interface Threat {
  kind: 'mate' | 'fork' | 'win';
  uci: string;
  san: string;
  /** πιρούνι: τα δύο κομμάτια· κέρδος: το κομμάτι */
  targets: number[];
}

function findThreat(pos: Position): Threat | null {
  const me = pos.turn;
  let fork: Threat | null = null;
  let win: Threat | null = null;
  for (const mv of pos.legalMoves()) {
    const p = pos.clone();
    p.makeMove(mv);
    const to = moveTo(mv);
    const t = { uci: pos.moveToUci(mv), san: '' };
    if (p.inCheck() && p.isCheckmate()) return { kind: 'mate', ...t, san: pos.san(mv), targets: [] };
    if (!fork && typeAt(pos, moveFrom(mv)) !== KING && !p.isAttacked(to, me ^ 1)) {
      const ft = forkTargets(p, to);
      if (ft.length) fork = { kind: 'fork', ...t, san: pos.san(mv), targets: ft.slice(0, 2) };
    }
    if (!win && mv & F_CAPTURE && !(mv & F_EP)) {
      const ct = typeAt(pos, to);
      if (ct >= KNIGHT && ct !== KING && danger(pos, to)) win = { kind: 'win', ...t, san: pos.san(mv), targets: [to] };
    }
  }
  return fork ?? win;
}

/** Η απειλή ίσχυε ήδη στο `pos` (με τη σειρά στον ίδιο παίκτη): η ίδια κίνηση έκανε ήδη ματ / πιρούνι / κέρδιζε το κομμάτι. */
function threatHolds(pos: Position, t: Threat): boolean {
  const mv = pos.parseUci(t.uci);
  if (!mv) return false;
  const p = pos.clone();
  p.makeMove(mv);
  const to = moveTo(mv);
  if (t.kind === 'mate') return p.isCheckmate();
  if (t.kind === 'fork') return !p.isAttacked(to, pos.turn ^ 1) && forkTargets(p, to).length > 0;
  return Boolean(mv & F_CAPTURE) && danger(pos, to) !== null;
}

/**
 * Μπαταρία προς τον βασιλιά: το κομμάτι που κινήθηκε και η βασίλισσα (ή ο αξιωματικός / πύργος μαζί της) στην ίδια
 * γραμμή, κολλητά, με τη γραμμή να φτάνει στο τετράγωνο του αντίπαλου βασιλιά ή δίπλα του.
 */
function battery(pos: Position, to: number): 'bishop' | 'rook' | null {
  const me = colorAt(pos, to);
  const t = typeAt(pos, to);
  if (t !== QUEEN && t !== BISHOP && t !== ROOK) return null;
  const k = pos.kingSq[me ^ 1];
  const zone = (s: number) => Math.abs(file(s) - file(k)) <= 1 && Math.abs(rank(s) - rank(k)) <= 1;
  const first = (from: number, d: number) => {
    for (let s = from + d; !(s & 0x88); s += d) if (pos.board[s]) return s;
    return -1;
  };
  for (const d of t === BISHOP ? DIAG : t === ROOK ? ORTH : [...DIAG, ...ORTH]) {
    const partner = (s: number) => s >= 0 && colorAt(pos, s) === me && (t === QUEEN ? typeAt(pos, s) === (DIAG.includes(d) ? BISHOP : ROOK) : typeAt(pos, s) === QUEEN);
    const ahead = first(to, d);
    const front = partner(first(to, -d)) ? to : partner(ahead) ? ahead : -1;
    if (front < 0) continue;
    for (let s = front + d; !(s & 0x88); s += d) {
      if (zone(s)) return DIAG.includes(d) ? 'bishop' : 'rook';
      if (pos.board[s]) break;
    }
  }
  return null;
}

/** Ο βασιλιάς του `color` είναι εκτεθειμένος: το πολύ ένα πιόνι μπροστά του (στις 3 στήλες γύρω του, ως 2 γραμμές). */
function exposedKing(pos: Position, color: number): boolean {
  const k = pos.kingSq[color];
  const dir = color === 0 ? 16 : -16;
  let shield = 0;
  for (const df of [-1, 0, 1]) {
    for (const step of [1, 2]) {
      const s = k + step * dir + df;
      if (!(s & 0x88) && pos.board[s] === (PAWN | (color << 3))) {
        shield++;
        break;
      }
    }
  }
  return shield <= 1;
}

/** Πόσα κομμάτια του `by` (όχι πιόνια / βασιλιάς) χτυπούν τα τετράγωνα γύρω από τον αντίπαλο βασιλιά. */
function kingZoneAttackers(pos: Position, by: number): number {
  const k = pos.kingSq[by ^ 1];
  let n = 0;
  forEachPiece(pos, by, (s, t) => {
    if (t === PAWN || t === KING) return;
    for (let dr = -1; dr <= 1; dr++) {
      for (let df = -1; df <= 1; df++) {
        const z = k + dr * 16 + df;
        if (!(z & 0x88) && pos.pieceAttacks(s, z)) {
          n++;
          return;
        }
      }
    }
  });
  return n;
}

// ---------------------------------------------------------------------------
// τι έχει ήδη πει η Ruru

/** Τι έχει πει η Ruru σε έναν παίκτη: σε ποια κίνησή του ειπώθηκε τελευταία φορά κάθε θέμα και πόσες φορές. */
export interface CoachMemory {
  /** πόσες κινήσεις του παίκτη σχολιάστηκαν */
  n: number;
  last: Map<string, number>;
  times: Map<string, number>;
}

export const coachMemory = (): CoachMemory => ({ n: 0, last: new Map(), times: new Map() });

/** Πόσες δικές του κινήσεις «ξεκουράζεται» ένα συνηθισμένο θέμα πριν ξαναειπωθεί. */
export const COOLDOWN = 6;

/**
 * Τα συνηθισμένα θέματα (με «διάλειμμα», και το «κερδίζει υλικό» / «ασταμάτητο πιόνι», που αλλιώς θα λέγονταν σε κάθε
 * κίνηση μιας σειράς)· τα υπόλοιπα (ματ, πιρούνι, κρεμασμένο κομμάτι…) είναι γεγονότα και λέγονται πάντα.
 */
const ROUTINE = new Set([
  'develop',
  'centre',
  'recapture',
  'file',
  'seventh',
  'passed',
  'simplify',
  'doubled',
  'forcesMate',
  'threatFork',
  'threatWin',
  'battery',
  'kingAttack',
  'trendBuild',
  'trendPress',
  'trendLost',
  'drop',
  'ownDoubled',
  'betterSquare',
  'promoRun',
  'gain',
]);
const routine = (key: string) => ROUTINE.has(key.replace(/^b-/, ''));

// ---------------------------------------------------------------------------
// γεγονότα μιας κίνησης

interface Fact {
  /** είδος (για τις προτεραιότητες, το «διάλειμμα» και τα tests) */
  key: string;
  el: string;
  en: string;
}

interface Move {
  pos: Position;
  move: number;
  san: string;
  after: Position;
  /** η κίνηση και η συνέχεια της μηχανής (UCI) */
  line: string[];
}

function makeMove(pos: Position, uci: string, rest: string[]): Move | null {
  const move = pos.parseUci(uci);
  if (!move) return null;
  const after = pos.clone();
  const s = pos.san(move);
  after.makeMove(move);
  return { pos, move, san: s, after, line: [uci, ...rest] };
}

/** Μία από τις διατυπώσεις, με τη σειρά: κάθε φορά που ξαναλέγεται ένα θέμα αλλάζει η διατύπωση. */
type Vary = (key: string, n: number) => number;

/**
 * Τι κάνει μια κίνηση (`played`: η κίνηση της παρτίδας, ενεστώτας· `best`: η καλύτερη που δεν παίχτηκε, «θα …»),
 * με τη σειρά σπουδαιότητας: ματ, πιρούνι, ανακαλυπτική επίθεση, κάρφωμα / σούβλα, δωρεάν κομμάτι, παγίδευση,
 * κέρδος υλικού, ροκέ, προαγωγή / ελεύθερο πιόνι, πύργος σε στήλη / 7η, απλοποίηση, διπλωμένα πιόνια του αντιπάλου,
 * ανάπτυξη, κέντρο, αναπλήρωση.
 * `recapture`: το τετράγωνο όπου μόλις πήρε ο αντίπαλος (η αιχμαλωσία εκεί είναι αναπλήρωση, όχι κέρδος).
 */
function moveFacts(m: Move, ctx: 'played' | 'best', o: { early: boolean; recapture: number; who?: Who }, vary: Vary): Fact[] {
  const out: Fact[] = [];
  const me = m.pos.turn;
  const from = moveFrom(m.move);
  const to = moveTo(m.move);
  const t = typeAt(m.pos, from);
  const S = san(m.san);
  const key = (k: string) => (ctx === 'played' ? k : `b-${k}`);
  const say = (k: string, el: string, en: string, elBest: string, enBest: string) => out.push(ctx === 'played' ? { key: key(k), el, en } : { key: key(k), el: elBest, en: enBest });
  /** διατυπώσεις [el, en] για την κίνηση που παίχτηκε, με τη σειρά των επαναλήψεων */
  const pick = (k: string, forms: Array<[string, string]>) => forms[vary(key(k), forms.length)];

  if (m.after.isCheckmate()) {
    say('mate', 'Ματ!', 'Checkmate!', `Το ${S} θα έκανε ματ.`, `${S} would have been checkmate.`);
    return out;
  }
  const gain = swing(m.pos, m.line, 'gain');
  const isRecapture = Boolean(m.move & F_CAPTURE) && to === o.recapture;

  const fork = forkTargets(m.after, to);
  if (fork.length && gain >= 1) {
    const [a, b] = fork.map((s) => NAMES[typeAt(m.after, s)]);
    const who = NAMES[t];
    say('fork', `Πιρούνι: ${who.nom} χτυπά ${a.acc} και ${b.acc}.`, `A fork: the ${who.en} hits the ${a.en} and the ${b.en}.`, `Το ${S} θα έκανε πιρούνι ${a.sto} και ${b.sto}.`, `${S} would have forked the ${a.en} and the ${b.en}.`);
  }
  // ανακαλυπτική επίθεση — όχι όταν ο «στόχος» απλώς ξαναπαίρνει το κομμάτι που κινήθηκε (και φεύγει από τη γραμμή)
  const disc0 = discovered(m.pos, m.move, m.after);
  const rep1 = m.line[1] ? m.after.parseUci(m.line[1]) : 0;
  const disc = disc0 && !(rep1 && rep1 & F_CAPTURE && moveFrom(rep1) === disc0.target && moveTo(rep1) === to) ? disc0 : null;
  if (disc) {
    const n = NAMES[typeAt(m.after, disc.from)];
    const at = squareName(disc.from);
    if (typeAt(m.after, disc.target) === KING) {
      const double = m.after.checkers().length >= 2;
      if (double || gain >= 1)
        say(
          'discovered',
          double ? `Διπλό σαχ: ${n.nom} στο ${at} και ${NAMES[t].nom} μαζί!` : `Ανακαλυπτικό σαχ από ${n.acc} στο ${at}.`,
          double ? `Double check: the ${n.en} on ${at} and the ${NAMES[t].en} together!` : `A discovered check from the ${n.en} on ${at}.`,
          `Το ${S} θα έκανε ${double ? 'διπλό' : 'ανακαλυπτικό'} σαχ.`,
          `${S} would have given a ${double ? 'double' : 'discovered'} check.`,
        );
    } else if (gain >= 1) {
      const x = NAMES[typeAt(m.after, disc.target)];
      const xt = squareName(disc.target);
      say('discovered', `Ανακαλυπτική επίθεση: ${n.nom} στο ${at} χτυπά τώρα ${x.acc} στο ${xt}.`, `A discovered attack: the ${n.en} on ${at} now hits the ${x.en} on ${xt}.`, `Το ${S} θα έκανε ανακαλυπτική επίθεση ${x.sto} στο ${xt}.`, `${S} would have been a discovered attack on the ${x.en} on ${xt}.`);
    }
  }
  const lm = lineMotif(m.after, to);
  if (lm && (lm.kind === 'pin' ? pinBites(m.after, lm.front, gain) : gain >= 1)) {
    const f = NAMES[typeAt(m.after, lm.front)];
    const b = NAMES[typeAt(m.after, lm.back)];
    if (lm.kind === 'pin') {
      const tgt = typeAt(m.after, lm.back) === KING ? { el: 'στον βασιλιά', en: 'to the king' } : { el: 'στη βασίλισσα', en: 'to the queen' };
      const at = squareName(lm.front);
      say('pin', `Καρφώνει ${f.acc} στο ${at} ${tgt.el}.`, `Pins the ${f.en} on ${at} ${tgt.en}.`, `Το ${S} θα κάρφωνε ${f.acc} στο ${at} ${tgt.el}.`, `${S} would have pinned the ${f.en} on ${at} ${tgt.en}.`);
    } else {
      say('skewer', `Σούβλα: χτυπά ${f.acc} και πίσω ${GEN[f.g]} ${b.acc}.`, `A skewer: it hits the ${f.en} with the ${b.en} behind it.`, `Το ${S} θα έκανε σούβλα: ${f.acc} και πίσω ${GEN[f.g]} ${b.acc}.`, `${S} would have skewered the ${f.en} and the ${b.en} behind it.`);
    }
  }
  if (m.move & F_CAPTURE && !(m.move & F_EP) && !isRecapture) {
    const ct = typeAt(m.pos, to);
    if (danger(m.pos, to) === 'free' && gain >= VAL[ct]) {
      const n = NAMES[ct];
      const at = squareName(to);
      say('free', `Παίρνει δωρεάν ${n.acc} στο ${at}.`, `Wins the ${n.en} on ${at} for free.`, `${o.who === 'theirs' ? 'Ο αντίπαλός σου έχασε' : 'Έχασες'} ${ct === PAWN ? 'ένα δωρεάν πιόνι' : `δωρεάν ${n.bare}`} στο ${at} — το ${S} θα ${PRON[n.g]} κέρδιζε.`, `${o.who === 'theirs' ? 'Your opponent' : 'You'} missed a free ${n.en} on ${at} — ${S} would have won it.`);
    }
  }
  // παγίδευση: ένα κομμάτι που χτυπά η κίνηση δεν έχει πού να πάει, και η γραμμή το κερδίζει
  forEachPiece(m.after, me ^ 1, (s, ts) => {
    if (out.some((f) => f.key === key('trapped')) || !m.after.pieceAttacks(to, s) || !trapped(m.after, s) || gain < VAL[ts] - 1) return;
    const n = NAMES[ts];
    const at = squareName(s);
    say('trapped', `Παγιδεύει ${n.acc} στο ${at}: δεν έχει ασφαλές τετράγωνο.`, `Traps the ${n.en} on ${at}: it has no safe square.`, `Το ${S} θα παγίδευε ${n.acc} στο ${at}.`, `${S} would have trapped the ${n.en} on ${at}.`);
  });
  if (!out.length && gain >= 2 && !isRecapture) {
    // το κέρδος έρχεται από προαγωγή στη γραμμή: το λέμε έτσι, όχι «+8»
    const r = play(m.pos, m.line, 6);
    if (r.moves.some((mv, i) => i % 2 === 0 && movePromo(mv))) say('promoRun', 'Το πιόνι πάει ασταμάτητο για προαγωγή.', 'The pawn is running through to promote.', `Το ${S} θα έστελνε το πιόνι για προαγωγή.`, `${S} would have sent the pawn through to promote.`);
    else say('gain', `Κερδίζει υλικό (+${gain}).`, `Wins material (+${gain}).`, `Το ${S} θα κέρδιζε υλικό (+${gain}).`, `${S} would have won material (+${gain}).`);
  }

  if (m.move & F_CASTLE) say('castle', 'Ροκέ: ο βασιλιάς σε ασφάλεια και ο πύργος μπαίνει στο παιχνίδι.', 'Castles: the king is safe and the rook joins the game.', `Καλύτερο ήταν το ροκέ ${S}, για την ασφάλεια του βασιλιά.`, `Castling with ${S} was better, for king safety.`);

  const promo = movePromo(m.move);
  if (t === PAWN && promo) {
    const n = NAMES[promo];
    say('promote', `Προάγεται σε ${n.bare}!`, `Promotes to a ${n.en}!`, `Το ${S} θα προήγαγε το πιόνι σε ${n.bare}.`, `${S} would have promoted the pawn to a ${n.en}.`);
  } else if (t === PAWN && passed(m.after, to)) {
    // μόνο αν το πιόνι αντέχει την απάντηση της μηχανής (αλλιώς δεν είναι «ελεύθερο πιόνι» αλλά πιόνι που χάνεται)
    const r = play(m.pos, m.line, 2);
    const survives = r.pos.length >= 2 ? r.pos[1].board[to] === m.after.board[to] : danger(m.after, to) === null;
    const rel = me === 0 ? rank(to) : 7 - rank(to);
    const at = squareName(to);
    if (survives && !(passed(m.pos, from) && !(m.move & F_CAPTURE))) say('passed', `Δημιουργεί ελεύθερο πιόνι στο ${at}.`, `Creates a passed pawn on ${at}.`, `Το ${S} θα δημιουργούσε ελεύθερο πιόνι στο ${at}.`, `${S} would have created a passed pawn on ${at}.`);
    else if (survives && rel >= 4) {
      const [el, en] = pick('passed', [
        [`Προωθεί το ελεύθερο πιόνι στο ${at}.`, `Pushes the passed pawn to ${at}.`],
        [`Το ελεύθερο πιόνι προχωρά στο ${at}.`, `The passed pawn advances to ${at}.`],
      ]);
      say('passed', el, en, `Το ${S} θα προωθούσε το ελεύθερο πιόνι στο ${at}.`, `${S} would have pushed the passed pawn to ${at}.`);
    }
  }

  if (t === ROOK && !(m.move & F_CASTLE)) {
    const own = pawnFiles(m.after, me)[file(to)];
    const all = own + pawnFiles(m.after, me ^ 1)[file(to)];
    const f = FILES[file(to)];
    const rel = me === 0 ? rank(to) : 7 - rank(to);
    if (file(to) !== file(from) && own === 0) {
      const k = all === 0 ? { el: 'ανοιχτή', en: 'open' } : { el: 'ημιανοιχτή', en: 'half-open' };
      const [el, en] = pick('file', [
        [`Φέρνει τον πύργο στην ${k.el} στήλη ${f}.`, `Brings the rook to the ${k.en} ${f}-file.`],
        [`Ο πύργος πιάνει την ${k.el} στήλη ${f}.`, `The rook takes the ${k.en} ${f}-file.`],
      ]);
      say('file', el, en, `Η καλύτερη κίνηση ήταν το ${S}, φέρνοντας τον πύργο στην ${k.el} στήλη ${f}.`, `The best move was ${S}, bringing the rook to the ${k.en} ${f}-file.`);
    } else if (rel === 6 && rank(from) !== rank(to)) {
      const el = me === 0 ? '7η' : '2η';
      const en = me === 0 ? '7th' : '2nd';
      say('seventh', `Ο πύργος μπαίνει στην ${el} γραμμή.`, `The rook reaches the ${en} rank.`, `Το ${S} θα έφερνε τον πύργο στην ${el} γραμμή.`, `${S} would have brought the rook to the ${en} rank.`);
    }
  }

  // απλοποίηση: ίση ανταλλαγή κομματιών (κίνηση + απάντηση) όταν ο παίκτης είναι μπροστά σε υλικό — όχι αναπλήρωση,
  // όχι όταν είναι σε σαχ, όχι ανταλλαγή πιονιών
  if (m.move & F_CAPTURE && !isRecapture && !m.pos.inCheck() && VAL[typeAt(m.pos, to)] >= 3 && material(m.pos, me) >= 2) {
    const r = play(m.pos, m.line, 2);
    if (r.pos.length === 2 && r.moves[1] & F_CAPTURE && material(r.pos[1], me) === material(m.pos, me)) {
      if (queens(m.pos) === 2 && queens(r.pos[1]) === 0) say('simplify', 'Ανταλλάσσει τις βασίλισσες με υλικό πλεονέκτημα: πιο απλό φινάλε.', 'Trades queens while ahead in material: a simpler ending.', `Το ${S} θα οδηγούσε σε ανταλλαγή βασιλισσών με υλικό πλεονέκτημα.`, `${S} would have led to a queen trade while ahead in material.`);
      else say('simplify', 'Απλοποιεί με ανταλλαγή, έχοντας υλικό πλεονέκτημα.', 'Simplifies with a trade while ahead in material.', `Το ${S} θα απλοποιούσε με ανταλλαγή.`, `${S} would have simplified with a trade.`);
    }
  }

  // ο αντίπαλος ξαναπαίρνει με πιόνι και μένει με διπλωμένα πιόνια
  if (ctx === 'played' && m.move & F_CAPTURE) {
    const r = play(m.after, m.line.slice(1), 1);
    const rm = r.moves[0];
    if (rm && rm & F_CAPTURE && moveTo(rm) === to && typeAt(m.after, moveFrom(rm)) === PAWN) {
      const now = pawnFiles(r.pos[0], me ^ 1)[file(to)];
      if (now >= 2 && now > pawnFiles(m.after, me ^ 1)[file(to)]) {
        const f = FILES[file(to)];
        if (o.who === 'theirs') say('doubled', `Μένεις με διπλωμένα πιόνια στη στήλη ${f}.`, `You are left with doubled pawns on the ${f}-file.`, '', '');
        else say('doubled', `Ο αντίπαλος${o.who ? ' σου' : ''} μένει με διπλωμένα πιόνια στη στήλη ${f}.`, `${o.who ? 'Your' : 'The'} opponent is left with doubled pawns on the ${f}-file.`, '', '');
      }
    }
  }

  if (o.early && (t === KNIGHT || t === BISHOP) && rank(from) === (me === 0 ? 0 : 7)) {
    const n = NAMES[t];
    const at = squareName(to);
    const [el, en] = pick('develop', [
      [`Αναπτύσσει ${n.acc} στο ${at}.`, `Develops the ${n.en} to ${at}.`],
      [`${ucFirst(n.nom)} βγαίνει στο ${at}.`, `The ${n.en} comes out to ${at}.`],
      [`Φέρνει ${n.acc} στο παιχνίδι (${at}).`, `Brings the ${n.en} into play (${at}).`],
    ]);
    say('develop', el, en, `Καλύτερο ήταν να αναπτύξεις ${n.acc} με το ${S}.`, `Developing the ${n.en} with ${S} was better.`);
  }
  if (o.early && t === PAWN && (me === 0 ? [0x33, 0x34] : [0x43, 0x44]).includes(to)) {
    const at = squareName(to);
    const [el, en] = pick('centre', [
      [`Πιάνει το κέντρο με το πιόνι στο ${at}.`, `Takes the centre with the pawn on ${at}.`],
      [`Το πιόνι στο ${at} κερδίζει χώρο στο κέντρο.`, `The pawn on ${at} claims space in the centre.`],
    ]);
    say('centre', el, en, `Καλύτερο ήταν το ${S}, για να ${o.who === 'theirs' ? 'πιάσει' : 'πιάσεις'} το κέντρο.`, `${S} was better, taking the centre.`);
  }
  if (isRecapture) {
    const at = squareName(to);
    const [el, en] = pick('recapture', [
      [`Ξαναπαίρνει στο ${at}.`, `Recaptures on ${at}.`],
      [`Παίρνει πίσω το υλικό στο ${at}.`, `Wins the material back on ${at}.`],
    ]);
    say('recapture', el, en, `Καλύτερο ήταν να ξαναπάρεις με το ${S}.`, `Recapturing with ${S} was better.`);
  }
  return out.filter((f) => f.el);
}

/**
 * Τι «στήνει» μια καλή κίνηση: μια νέα απειλή (τι θα έκανε αν ξαναέπαιζε αμέσως — μόνο χωρίς σαχ), μπαταρία προς τον
 * βασιλιά, ή περισσότερη πίεση σε εκτεθειμένο βασιλιά (όταν το επιβεβαιώνει και η αξιολόγηση).
 */
function setupFact(m: Move, povAfter: number, vary: Vary): Fact | null {
  const me = m.pos.turn;
  const to = moveTo(m.move);
  // ο αντίπαλος απαντά παίρνοντας το κομμάτι που κινήθηκε: η μπαταρία / η επίθεση χάνεται, και η «απειλή» δεν μετρά
  // όταν την παίρνει το ίδιο το κομμάτι που απειλείται (απλή ανταλλαγή)
  const rm = m.line[1] ? m.after.parseUci(m.line[1]) : 0;
  const taker = rm && rm & F_CAPTURE && moveTo(rm) === to ? moveFrom(rm) : -1;
  const np = passTurn(m.after);
  const t = np ? findThreat(np) : null;
  if (np && t && !t.targets.includes(taker)) {
    if (!threatHolds(m.pos, t)) {
      const S = san(t.san);
      if (t.kind === 'mate') return { key: 'threatMate', el: `Απειλεί ματ με το ${S}.`, en: `Threatens mate with ${S}.` };
      if (t.kind === 'fork') {
        const [a, b] = t.targets.map((s) => NAMES[typeAt(np, s)]);
        return { key: 'threatFork', el: `Στήνει πιρούνι: το ${S} θα χτυπούσε ${a.acc} και ${b.acc}.`, en: `Sets up a fork: ${S} would hit the ${a.en} and the ${b.en}.` };
      }
      const n = NAMES[typeAt(np, t.targets[0])];
      const at = squareName(t.targets[0]);
      const forms: Array<[string, string]> = [
        [`Απειλεί ${n.acc} στο ${at}.`, `Threatens the ${n.en} on ${at}.`],
        [`Βάζει στο στόχαστρο ${n.acc} στο ${at}.`, `Takes aim at the ${n.en} on ${at}.`],
      ];
      const [el, en] = forms[vary('threatWin', forms.length)];
      return { key: 'threatWin', el, en };
    }
  }
  if (taker >= 0) return null;
  const bat = battery(m.after, to);
  if (bat && !battery(m.pos, moveFrom(m.move))) {
    return bat === 'bishop'
      ? { key: 'battery', el: 'Στήνει μπαταρία βασίλισσας–αξιωματικού προς τον βασιλιά.', en: 'Lines up a queen–bishop battery against the king.' }
      : { key: 'battery', el: 'Στήνει μπαταρία βασίλισσας–πύργου προς τον βασιλιά.', en: 'Lines up a queen–rook battery against the king.' };
  }
  if (povAfter >= 150 && queens(m.after, me) && exposedKing(m.after, me ^ 1)) {
    const a1 = kingZoneAttackers(m.after, me);
    if (a1 >= 3 && a1 > kingZoneAttackers(m.pos, me)) {
      const forms: Array<[string, string]> = [
        ['Ανεβάζει την πίεση στον εκτεθειμένο βασιλιά.', 'Steps up the pressure on the exposed king.'],
        ['Ακόμη ένα κομμάτι στην επίθεση κατά του εκτεθειμένου βασιλιά.', 'One more piece joins the attack on the exposed king.'],
      ];
      const [el, en] = forms[vary('kingAttack', forms.length)];
      return { key: 'kingAttack', el, en };
    }
  }
  return null;
}

/** Τι επέτρεψε η κίνηση με την καλύτερη απάντηση του αντιπάλου: ματ, πιρούνι, ανακαλυπτική επίθεση, κάρφωμα / σούβλα, παγίδευση, κρεμασμένο κομμάτι. */
function allowedFact(m: Move, mateIn: number | null): Fact | null {
  const me = m.pos.turn;
  const reply = m.line.slice(1);
  if (mateIn !== null) {
    const r = play(m.after, reply, 2 * mateIn - 1);
    const end = r.pos.at(-1);
    const last = r.moves.at(-1);
    let backRank = false;
    if (end && last && end.isCheckmate()) {
      const k = end.kingSq[me];
      backRank = rank(k) === (me === 0 ? 0 : 7) && rank(moveTo(last)) === rank(k) && [ROOK, QUEEN].includes(typeAt(end, moveTo(last)));
    }
    return backRank
      ? { key: 'allowsMate', el: `Επιτρέπει ματ σε ${mateIn} — η ${me === 0 ? '1η' : '8η'} γραμμή είναι αδύναμη.`, en: `Allows mate in ${mateIn} — the back rank is weak.` }
      : { key: 'allowsMate', el: `Επιτρέπει ματ σε ${mateIn}.`, en: `Allows mate in ${mateIn}.` };
  }
  // όλα τα παρακάτω μόνο αν ο παίκτης πράγματι χάνει υλικό στη γραμμή της μηχανής
  if (swing(m.pos, m.line, 'loss') > -1) return null;
  const r = play(m.after, reply, 1);
  const rm = r.moves[0];
  if (!rm) return null;
  const pos3 = r.pos[0];
  const rto = moveTo(rm);
  const R = san(m.after.san(rm));
  const fork = forkTargets(pos3, rto);
  if (fork.length) {
    const [a, b] = fork.map((s) => NAMES[typeAt(pos3, s)]);
    return { key: 'allowsFork', el: `Επιτρέπει πιρούνι: το ${R} χτυπά ${a.acc} και ${b.acc}.`, en: `Allows a fork: ${R} hits the ${a.en} and the ${b.en}.` };
  }
  // ανακαλυπτική επίθεση — εκτός αν η ίδια η απάντηση παίρνει κάτι τουλάχιστον τόσο πολύτιμο όσο ο στόχος της
  // (τότε το ουσιαστικό είναι το κομμάτι που χάνεται, π.χ. ο αξιωματικός, όχι ένα πιόνι που «χτυπιέται»)
  const disc0 = discovered(m.after, rm, pos3);
  const taken = rm & F_CAPTURE && colorAt(m.after, rto) === me ? VAL[typeAt(m.after, rto)] : 0;
  const disc = disc0 && (typeAt(pos3, disc0.target) === KING || VAL[typeAt(pos3, disc0.target)] > taken) ? disc0 : null;
  if (disc) {
    const x = NAMES[typeAt(pos3, disc.target)];
    return typeAt(pos3, disc.target) === KING
      ? { key: 'allowsDiscovered', el: `Επιτρέπει ανακαλυπτικό σαχ με το ${R}.`, en: `Allows a discovered check with ${R}.` }
      : { key: 'allowsDiscovered', el: `Επιτρέπει ανακαλυπτική επίθεση: με το ${R} χτυπιέται ${x.nom} στο ${squareName(disc.target)}.`, en: `Allows a discovered attack: ${R} uncovers an attack on the ${x.en} on ${squareName(disc.target)}.` };
  }
  const lm = lineMotif(pos3, rto);
  if (lm) {
    const f = NAMES[typeAt(pos3, lm.front)];
    const b = NAMES[typeAt(pos3, lm.back)];
    return lm.kind === 'pin'
      ? { key: 'allowsPin', el: `Επιτρέπει κάρφωμα: το ${R} καρφώνει ${f.acc} ${typeAt(pos3, lm.back) === KING ? 'στον βασιλιά' : 'στη βασίλισσα'}.`, en: `Allows a pin: ${R} pins the ${f.en} to the ${b.en}.` }
      : { key: 'allowsSkewer', el: `Επιτρέπει σούβλα: το ${R} χτυπά ${f.acc} και πίσω ${GEN[f.g]} ${b.acc}.`, en: `Allows a skewer: ${R} hits the ${f.en} with the ${b.en} behind it.` };
  }
  let trap: number | null = null;
  forEachPiece(pos3, me, (s) => {
    if (trap === null && pos3.pieceAttacks(rto, s) && trapped(pos3, s)) trap = s;
  });
  if (trap !== null) {
    const n = NAMES[typeAt(pos3, trap)];
    return { key: 'allowsTrap', el: `Επιτρέπει το ${R}, που παγιδεύει ${n.acc} στο ${squareName(trap)}.`, en: `Allows ${R}, trapping the ${n.en} on ${squareName(trap)}.` };
  }
  // κρεμασμένο κομμάτι — όχι όταν απλώς ξαναπαίρνεται κάτι που μόλις πήρε (ανταλλαγή ίσης ή μεγαλύτερης αξίας)
  const exchange = Boolean(m.move & F_CAPTURE) && rto === moveTo(m.move) && VAL[typeAt(m.pos, rto)] >= VAL[typeAt(m.after, rto)];
  if (rm & F_CAPTURE && !(rm & F_EP) && colorAt(m.after, rto) === me && !exchange) {
    const n = NAMES[typeAt(m.after, rto)];
    const at = squareName(rto);
    const d = danger(m.after, rto);
    if (d === 'free') return { key: 'hanging', el: `Αφήνει ${n.acc} στο ${at} ανυπεράσπιστ${ADJ[n.g]} — το ${R} ${PRON[n.g]} κερδίζει.`, en: `Leaves the ${n.en} on ${at} undefended — ${R} wins it.` };
    if (d === 'cheaper') return { key: 'hanging', el: `Χάνει ${n.acc} στο ${at} από το ${R}.`, en: `Loses the ${n.en} on ${at} to ${R}.` };
  }
  return null;
}

/**
 * «Αγνοεί την απειλή»: ο αντίπαλος απειλούσε κάτι συγκεκριμένο (ματ, πιρούνι, κέρδος κομματιού) πριν από την κίνηση,
 * και η μηχανή το εκτελεί αμέσως μετά — με επιβεβαιωμένο ματ ή απώλεια υλικού.
 */
function ignoredThreat(m: Move, inp: CoachInput, matedIn: number | null): Fact | null {
  const reply = m.line[1];
  const np = reply ? passTurn(m.pos) : null;
  const t = np ? findThreat(np) : null;
  if (!np || !t || t.uci !== reply) return null;
  if (t.kind === 'mate' ? matedIn === null : swing(m.pos, m.line, 'loss') > -1) return null;
  const rm = m.after.parseUci(reply);
  if (!rm) return null;
  const R = san(m.after.san(rm));
  let desc: Text;
  if (t.kind === 'mate') desc = matedIn === 1 ? { el: `το ${R} κάνει ματ.`, en: `${R} is mate.` } : { el: `το ${R} οδηγεί σε ματ.`, en: `${R} leads to mate.` };
  else if (t.kind === 'fork') {
    const [a, b] = t.targets.map((s) => NAMES[typeAt(np, s)]);
    desc = { el: `το ${R} κάνει πιρούνι ${a.sto} και ${b.sto}.`, en: `${R} forks the ${a.en} and the ${b.en}.` };
  } else {
    const n = NAMES[typeAt(np, t.targets[0])];
    desc = { el: `το ${R} κερδίζει ${n.acc} στο ${squareName(t.targets[0])}.`, en: `${R} wins the ${n.en} on ${squareName(t.targets[0])}.` };
  }
  // η απειλή στήθηκε με την προηγούμενη κίνηση του αντιπάλου: δεν υπήρχε πριν από αυτή
  let by = '';
  if (inp.prevFen && inp.prev) {
    const pp = Position.fromFen(inp.prevFen);
    const pm = pp.parseUci(inp.prev.uci);
    if (pm && !threatHolds(pp, t)) by = pp.san(pm);
  }
  return by
    ? { key: 'ignoresThreat', el: `Αγνοεί την απειλή που έστησε το ${san(by)}: ${desc.el}`, en: `Ignores the threat set up by ${san(by)}: ${desc.en}` }
    : { key: 'ignoresThreat', el: `Αγνοεί την απειλή: ${desc.el}`, en: `Ignores the threat: ${desc.en}` };
}

// ---------------------------------------------------------------------------
// το σχόλιο

export interface CoachText extends Text {
  /** το είδος του κύριου γεγονότος (`fork`, `hanging`, `develop`…)· σε ήσυχη κίνηση χωρίς σχόλιο η κατηγορία της */
  key: string;
}

/** «Χαμένη νίκη: …», «Βγαίνει από τη θεωρία (…): …» — ή δύο προτάσεις, αν το σχόλιο έχει ήδη άνω-κάτω τελεία */
const prefixed = (f: Fact, el: string, en: string): Fact =>
  f.el.includes(':') ? { key: f.key, el: `${el}. ${f.el}`, en: `${en}. ${f.en}` } : { key: f.key, el: `${el}: ${lcFirst(f.el)}`, en: `${en}: ${lcFirst(f.en)}` };

/** Η αξιολόγηση από την πλευρά του παίκτη, σε εκατοστά στο [-1000, 1000] (ματ: ±1000). */
const povCp = (e: CoachEval, pov: number) => (e.mate !== null ? (e.mate === 0 ? 0 : Math.sign(pov * e.mate) * 1000) : Math.max(-1000, Math.min(1000, pov * (e.cp ?? 0))));

/**
 * Το σχόλιο της Ruru για μία κίνηση (0–2 προτάσεις). `mem`: τι έχει ήδη πει η Ruru στον ίδιο παίκτη (μία μνήμη ανά
 * πλευρά για όλη την παρτίδα), ώστε τα συνηθισμένα θέματα να μην επαναλαμβάνονται.
 */
export function coachMove(inp: CoachInput, mem: CoachMemory = coachMemory()): CoachText {
  const pos = Position.fromFen(inp.fen);
  const me = pos.turn;
  const pov = me === 0 ? 1 : -1;
  const m = makeMove(pos, inp.uci, inp.reply);
  if (!m) return { key: 'none', el: '', en: '' };
  const k = mem.n++;
  const cooling = (key: string) => routine(key) && mem.last.has(key) && k - mem.last.get(key)! < COOLDOWN;
  const vary: Vary = (key, n) => (mem.times.get(key) ?? 0) % n;
  const fresh = (fs: Fact[]) => fs.find((f) => !cooling(f.key)) ?? null;
  /** το τελικό σχόλιο: ό,τι ειπώθηκε μπαίνει στη μνήμη */
  const done = (a: Fact | null, b: Fact | null = null): CoachText => {
    for (const f of [a, b]) {
      if (!f) continue;
      mem.last.set(f.key, k);
      mem.times.set(f.key, (mem.times.get(f.key) ?? 0) + 1);
    }
    return { key: a?.key ?? b?.key ?? inp.cls, el: [a?.el, b?.el].filter(Boolean).join(' '), en: [a?.en, b?.en].filter(Boolean).join(' ') };
  };
  const best = inp.best[0] && inp.best[0] !== inp.uci ? makeMove(pos, inp.best[0], inp.best.slice(1)) : null;
  const recapture = inp.prev?.capture ? parseSq(inp.prev.uci.slice(2, 4)) : -1;
  const who: Who = inp.me === undefined || inp.me === null ? null : inp.me === me ? 'mine' : 'theirs';
  const theirs = who === 'theirs';
  const o = { early: inp.phase === 'opening' || inp.ply <= 24, recapture, who };

  // θεωρία: το όνομα του ανοίγματος στην τελευταία κίνηση θεωρίας και ό,τι κάνει η κίνηση (η κεφαλίδα λέει ήδη «Θεωρία»)
  if (inp.cls === 'book') {
    const name = inp.opening ? `${inp.opening.eco} ${inp.opening.name}` : '';
    const head: Fact | null = inp.lastBook && name ? { key: 'book', el: `Τελευταία κίνηση θεωρίας (${name}).`, en: `Last book move (${name}).` } : null;
    return done(head, fresh(moveFacts(m, 'played', o, vary)));
  }

  const mateOf = (e: CoachEval) => (e.mate !== null ? pov * e.mate : null);
  const mA = mateOf(inp.after);
  const mB = mateOf(inp.before);
  const povA = povCp(inp.after, pov);
  const povB = povCp(inp.before, pov);
  /** οι αξιολογήσεις μετά από τις τελευταίες κινήσεις του παίκτη (από την πλευρά του), μαζί με αυτή */
  const series = [...(inp.trend ?? []).map((x) => pov * x), povA];

  if (inp.cls === 'inaccuracy' || inp.cls === 'mistake' || inp.cls === 'blunder' || inp.cls === 'missed') {
    // 1) τι πήγε στραβά
    let problem: Fact | null = null;
    let better: Fact | null = null;
    if (mA !== null && mA < 0) problem = ignoredThreat(m, inp, -mA) ?? allowedFact(m, -mA);
    else if (mB !== null && mB > 0 && !(mA !== null && mA > 0)) {
      problem = best?.after.isCheckmate()
        ? { key: 'missedMate', el: `Υπήρχε ματ: ${san(best.san)}!`, en: `There was mate: ${san(best.san)}!` }
        : { key: 'missedMate', el: `Χάνει το ματ σε ${mB}${best ? `, που ξεκινούσε με ${san(best.san)}` : ''}.`, en: `Misses mate in ${mB}${best ? `, starting with ${san(best.san)}` : ''}.` };
    } else problem = ignoredThreat(m, inp, null) ?? allowedFact(m, null);
    if (!problem && inp.cls === 'inaccuracy' && typeAt(pos, moveFrom(m.move)) === PAWN && m.move & F_CAPTURE) {
      const f = file(moveTo(m.move));
      if (pawnFiles(m.after, me)[f] >= 2 && !cooling('ownDoubled')) problem = { key: 'ownDoubled', el: `${theirs ? 'Ο αντίπαλός σου μένει' : 'Μένεις'} με διπλωμένα πιόνια στη στήλη ${FILES[f]}.`, en: `It leaves ${theirs ? 'your opponent' : 'you'} with doubled pawns on the ${FILES[f]}-file.` };
    }
    // 2) τι ήταν καλύτερο
    if (best && problem?.key !== 'missedMate') {
      const sameSquare = m.move & F_CAPTURE && best.move & F_CAPTURE && moveTo(m.move) === moveTo(best.move) && moveFrom(m.move) !== moveFrom(best.move);
      // «σωστή ιδέα» μόνο σε ήπια ανακρίβεια: ίδιο κομμάτι, ίδιο είδος κίνησης, χωρίς απώλεια υλικού και χωρίς να μένει εκτεθειμένο
      const rightIdea =
        inp.cls === 'inaccuracy' &&
        !problem &&
        moveFrom(m.move) === moveFrom(best.move) &&
        !(best.move & F_CASTLE) &&
        !(m.move & F_CASTLE) &&
        Boolean(m.move & F_CAPTURE) === Boolean(best.move & F_CAPTURE) &&
        swing(m.pos, m.line, 'loss') > -1 &&
        danger(m.after, moveTo(m.move)) === null &&
        !cooling('betterSquare');
      if (sameSquare) {
        const at = squareName(moveTo(m.move));
        better = { key: 'betterCapture', el: `${theirs ? 'Υπήρχε καλύτερος τρόπος να πάρει' : 'Είχες καλύτερο τρόπο να πάρεις'} στο ${at} — το ${san(best.san)} ήταν πιο δυνατό.`, en: `There was a better way to capture on ${at} — ${san(best.san)} was stronger.` };
      } else if (rightIdea) {
        const pt = typeAt(pos, moveFrom(m.move));
        const n = NAMES[pt];
        const active = pt !== PAWN && pt !== KING && mobility(best.after, moveTo(best.move)) > mobility(m.after, moveTo(m.move));
        const what = fresh(moveFacts(best, 'played', o, vary).filter((f) => f.key !== 'develop'));
        const adj = active ? { el: 'πιο ενεργό', en: 'more active' } : { el: 'καλύτερο', en: 'better' };
        const forms: Array<[string, string]> = [
          [`Σωστή ιδέα να ${theirs ? 'κινήσει' : 'κινήσεις'} ${n.acc}, αλλά το ${san(best.san)} ήταν ${adj.el}`, `Right idea to move the ${n.en}, but ${san(best.san)} was ${adj.en}`],
          [`${ucFirst(n.nom)} ήταν το σωστό κομμάτι, όμως το ${san(best.san)} ήταν ${adj.el}`, `The ${n.en} was the right piece, but ${san(best.san)} was ${adj.en}`],
        ];
        const [el, en] = forms[vary('betterSquare', forms.length)];
        better = { key: 'betterSquare', el: `${el}${what ? `: ${lcFirst(what.el)}` : '.'}`, en: `${en}${what ? `: ${lcFirst(what.en)}` : '.'}` };
      } else {
        const forms: Array<[string, string]> = [
          [`Καλύτερο ήταν το ${san(best.san)}.`, `${san(best.san)} was better.`],
          [`Προτιμότερο ήταν το ${san(best.san)}.`, `${san(best.san)} was preferable.`],
          [`Η μηχανή προτιμά το ${san(best.san)}.`, `The engine prefers ${san(best.san)}.`],
        ];
        const [el, en] = forms[vary('better', forms.length)];
        better = fresh(moveFacts(best, 'best', o, vary)) ?? { key: 'better', el, en };
      }
    }
    // χωρίς συγκεκριμένο λόγο: στην ανακρίβεια αρκεί ό,τι συγκεκριμένο λέει η καλύτερη κίνηση, αλλιώς πώς άλλαξε η θέση
    if (!problem && (inp.cls !== 'inaccuracy' || !better || (better.key === 'better' && !cooling('drop')))) {
      const a = evalBand(inp.before, pov);
      const b = evalBand(inp.after, pov);
      const little = inp.cls === 'inaccuracy';
      const forms: Array<[string, string]> =
        a.el === b.el
          ? theirs
            ? [[`Ο αντίπαλός σου χάνει ${little ? 'λίγο' : 'αρκετό'} έδαφος· η θέση του μένει ${b.el}.`, `Your opponent gives away ${little ? 'a little' : 'a lot of'} ground; their position stays ${b.en}.`]]
            : [[`Χάνεις ${little ? 'λίγο' : 'αρκετό'} έδαφος· η θέση μένει ${b.el}.`, `You give away ${little ? 'a little' : 'a lot of'} ground; the position stays ${b.en}.`]]
          : theirs
            ? [
                [`Η θέση του αντιπάλου σου πέφτει από ${a.el} σε ${b.el}.`, `Your opponent's position goes from ${a.en} to ${b.en}.`],
                [`Από ${a.el}, η θέση του αντιπάλου σου γίνεται ${b.el}.`, `From ${a.en}, your opponent's position becomes ${b.en}.`],
              ]
            : [
                [`Η θέση σου πέφτει από ${a.el} σε ${b.el}.`, `Your position goes from ${a.en} to ${b.en}.`],
                [`Από ${a.el}, η θέση σου γίνεται ${b.el}.`, `From ${a.en}, your position becomes ${b.en}.`],
              ];
      const [el, en] = forms[vary('drop', forms.length)];
      problem = { key: 'drop', el, en };
      // το νήμα: είχε χτίσει πλεονέκτημα τις προηγούμενες κινήσεις και τώρα χάνεται
      const built = series.slice(0, -1).filter((v) => v >= 120).length >= 2 && povB >= 100 && povA <= 60;
      if (built && !cooling('trendLost')) problem = { ...prefixed(problem, 'Χάνει το πλεονέκτημα που είχε χτίσει', 'Throws away the advantage built up'), key: 'trendLost' };
    }
    if (inp.cls === 'missed') {
      const lead = problem ?? better!;
      return done(prefixed(lead, 'Χαμένη νίκη', 'Missed win'), problem ? better : null);
    }
    return done(problem, better);
  }

  // καλή / καλύτερη / ! / !!
  const reason: Fact | null = inp.reason && (inp.cls === 'brilliant' || inp.cls === 'great') ? { key: inp.cls, el: `${inp.reason.el}.`, en: `${inp.reason.en}.` } : null;
  if (mA !== null && mA > 0 && !m.after.isCheckmate()) {
    // ματ στον ορίζοντα: λέγεται μία φορά, και η Ruru σωπαίνει όσο συνεχίζεται η σειρά των κινήσεων
    const mate: Fact = { key: 'forcesMate', el: `Οδηγεί σε ματ σε ${mA}.`, en: `Forces mate in ${mA}.` };
    if (cooling('forcesMate')) {
      mem.last.set('forcesMate', k);
      return done(reason);
    }
    return done(reason ?? mate, reason ? mate : null);
  }
  const facts = moveFacts(m, 'played', o, vary);
  const event = facts.find((f) => !routine(f.key)) ?? null;
  const setup = event ? null : setupFact(m, povA, vary);
  let top = event ?? (setup && !cooling(setup.key) ? setup : null) ?? fresh(facts);
  if (inp.firstOutOfBook && inp.opening && (!top || ['develop', 'centre', 'recapture'].includes(top.key))) {
    const name = `${inp.opening.eco} ${inp.opening.name}`;
    top = top ? prefixed(top, `Βγαίνει από τη θεωρία (${name})`, `Leaves the book (${name})`) : { key: 'outOfBook', el: `Βγαίνει από τη θεωρία (${name}).`, en: `Leaves the book (${name}).` };
  }
  // τιμωρία του προηγούμενου λάθους του αντιπάλου: με την καλύτερη απάντηση, όταν κερδίζει κάτι συγκεκριμένο
  // (ματ, τακτική, υλικό) ή η θέση είναι πια καθαρά καλύτερη — όχι με μια απλή αναπλήρωση ή υποχώρηση
  const wins = Boolean(top && ['mate', 'fork', 'discovered', 'pin', 'skewer', 'free', 'trapped', 'gain', 'promoRun'].includes(top.key));
  if (inp.prev && (inp.prev.nag === 2 || inp.prev.nag === 4) && inp.cls !== 'good' && top?.key !== 'recapture' && (wins || povB >= 150) && povA >= povB - 75) {
    const punish = theirs ? { el: 'Τιμωρεί το λάθος σου.', en: 'Punishes your mistake.' } : who ? { el: 'Τιμωρεί το λάθος του αντιπάλου σου.', en: "Punishes your opponent's mistake." } : { el: 'Τιμωρεί το λάθος του αντιπάλου.', en: "Punishes the opponent's mistake." };
    return done({ key: 'punish', ...punish }, top ?? reason);
  }
  if (reason) return done(reason, top && top.key !== 'free' && top.key !== 'gain' ? top : null);
  if (top) return done(top);
  // το νήμα της παρτίδας: σταδιακή άνοδος της αξιολόγησης στις τελευταίες κινήσεις του παίκτη
  if (series.length >= 4) {
    const s = series.slice(-4);
    const steady = s.every((v, i) => !i || v >= s[i - 1] - 15);
    const rise = s[3] - s[0];
    if (steady && rise >= 70 && s[3] < 1000) {
      if (s[0] < 100 && s[3] >= 120 && !cooling('trendBuild')) {
        const forms: Array<[string, string]> = [
          ['Χτίζει σταδιακά πλεονέκτημα.', 'Builds up an advantage step by step.'],
          ['Το πλεονέκτημα μεγαλώνει κίνηση με κίνηση.', 'The advantage grows move by move.'],
        ];
        const [el, en] = forms[vary('trendBuild', forms.length)];
        return done({ key: 'trendBuild', el, en });
      }
      if (s[0] >= 150 && !cooling('trendPress')) {
        const forms: Array<[string, string]> = [
          ['Αυξάνει την πίεση.', 'Keeps increasing the pressure.'],
          ['Σφίγγει κι άλλο τη θέση.', 'Tightens the grip further.'],
        ];
        const [el, en] = forms[vary('trendPress', forms.length)];
        return done({ key: 'trendPress', el, en });
      }
    }
  }
  // ήσυχη κίνηση χωρίς κάτι νέο: χωρίς σχόλιο (η κεφαλίδα λέει ήδη «Η καλύτερη κίνηση» / «Καλή κίνηση»)
  return done(null);
}

function parseSq(s: string): number {
  const f = s.charCodeAt(0) - 97;
  const r = s.charCodeAt(1) - 49;
  return f >= 0 && f < 8 && r >= 0 && r < 8 ? (r << 4) | f : -1;
}
