/** «Εγκέφαλος προπονητή» (core/coach.ts): ένα σχόλιο για κάθε ανιχνευτή, από θέσεις όπου το γεγονός ελέγχεται. */
import { describe, expect, it } from 'vitest';
import { START_FEN } from '../src/core/chess.ts';
import { COOLDOWN, coachMemory, coachMove, coachPlain, coachSegments, evalBand, type CoachInput, type CoachMemory } from '../src/core/coach.ts';
import { reviewGame, type GameEval } from '../src/core/review.ts';

const c = (fen: string, uci: string, o: Partial<CoachInput> = {}, mem: CoachMemory = coachMemory()) =>
  coachMove(
    {
      fen,
      uci,
      cls: 'best',
      best: [],
      reply: [],
      before: { cp: 0, mate: null },
      after: { cp: 0, mate: null },
      phase: 'middlegame',
      ply: 40,
      ...o,
    },
    mem,
  );

describe('coach: τακτική της κίνησης', () => {
  it('ματ', () => {
    const r = c('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8', { after: { cp: null, mate: 0 } });
    expect(r.el).toBe('Ματ!');
    expect(r.en).toBe('Checkmate!');
  });

  it('πιρούνι, επιβεβαιωμένο από το υλικό της γραμμής', () => {
    const r = c('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'b5c7', { reply: ['e8d8', 'c7a8', 'd8c8'] });
    expect(r.key).toBe('fork');
    expect(r.el).toBe('Πιρούνι: ο ίππος χτυπά τον βασιλιά και τον πύργο.');
    expect(r.en).toBe('A fork: the knight hits the king and the rook.');
    // χωρίς κέρδος υλικού στη γραμμή δεν λέγεται «πιρούνι»
    expect(c('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'b5c7', { reply: ['e8d7'] }).key).not.toBe('fork');
  });

  it('κάρφωμα στον βασιλιά', () => {
    const r = c('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5');
    expect(r.el).toBe('Καρφώνει τον ίππο στο c6 στον βασιλιά.');
    expect(r.en).toBe('Pins the knight on c6 to the king.');
  });

  it('σούβλα: σαχ στον βασιλιά και ο πύργος πίσω του', () => {
    const r = c('7r/8/8/7k/8/R7/8/6K1 w - - 0 1', 'a3h3', { reply: ['h5g6', 'h3h8', 'g6g7'] });
    expect(r.key).toBe('skewer');
    expect(r.el).toBe('Σούβλα: χτυπά τον βασιλιά και πίσω του τον πύργο.');
  });

  it('δωρεάν κομμάτι — αλλά όχι όταν είναι αναπλήρωση', () => {
    expect(c('4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1', 'd1d5', { reply: ['e8e7'] }).el).toBe('Παίρνει δωρεάν τον ίππο στο d5.');
    const back = c('4k3/8/8/4p3/3n4/2P5/8/4K3 w - - 0 1', 'c3d4', { reply: ['e5d4'], prev: { uci: 'c6d4', capture: true, nag: 0 } });
    expect(back.el).toBe('Ξαναπαίρνει στο d4.');
    expect(back.en).toBe('Recaptures on d4.');
  });
});

describe('coach: στρατηγική', () => {
  it('ροκέ', () => {
    expect(c('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1g1').el).toBe('Ροκέ: ο βασιλιάς σε ασφάλεια και ο πύργος μπαίνει στο παιχνίδι.');
  });

  it('πύργος σε ανοιχτή / ημιανοιχτή στήλη και στην 7η', () => {
    expect(c('4k3/pp6/8/8/8/8/PP6/R3K3 w - - 0 1', 'a1d1').el).toBe('Φέρνει τον πύργο στην ανοιχτή στήλη d.');
    expect(c('4k3/pp1p4/8/8/8/8/PP6/R3K3 w - - 0 1', 'a1d1').en).toBe('Brings the rook to the half-open d-file.');
    expect(c('4k3/8/8/8/8/8/8/R3K3 w - - 0 1', 'a1a7').el).toBe('Ο πύργος μπαίνει στην 7η γραμμή.');
  });

  it('ανάπτυξη και κέντρο στο άνοιγμα', () => {
    expect(c(START_FEN, 'g1f3', { phase: 'opening', ply: 1 }).el).toBe('Αναπτύσσει τον ίππο στο f3.');
    expect(c(START_FEN, 'e2e4', { phase: 'opening', ply: 1 }).el).toBe('Πιάνει το κέντρο με το πιόνι στο e4.');
    // όχι στο μέσο της παρτίδας: ήσυχη καλή κίνηση χωρίς κάτι νέο, χωρίς σχόλιο
    expect(c(START_FEN, 'g1f3').key).toBe('best');
    expect(c(START_FEN, 'g1f3').el).toBe('');
  });

  it('προαγωγή, νέο ελεύθερο πιόνι', () => {
    expect(c('4k3/P7/8/8/8/8/8/4K3 w - - 0 1', 'a7a8q').el).toBe('Προάγεται σε βασίλισσα!');
    expect(c('4k3/8/8/2p5/3P4/8/8/4K3 w - - 0 1', 'd4c5').el).toBe('Δημιουργεί ελεύθερο πιόνι στο c5.');
  });

  it('απλοποίηση: ανταλλαγή βασιλισσών με υλικό πλεονέκτημα', () => {
    const r = c('3qk3/8/8/8/8/8/R7/3QK3 w - - 0 1', 'd1d8', { reply: ['e8d8'] });
    expect(r.el).toBe('Ανταλλάσσει τις βασίλισσες με υλικό πλεονέκτημα: πιο απλό φινάλε.');
  });

  it('διπλωμένα πιόνια του αντιπάλου μετά την αναπλήρωση με πιόνι', () => {
    const r = c('4k3/5pp1/5n2/6B1/8/8/8/4K3 w - - 0 1', 'g5f6', { reply: ['g7f6'] });
    expect(r.el).toBe('Ο αντίπαλος μένει με διπλωμένα πιόνια στη στήλη f.');
  });

  it('θεωρία με το όνομα του ανοίγματος στην τελευταία κίνηση θεωρίας', () => {
    const r = c('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'f1c4', {
      cls: 'book',
      phase: 'opening',
      ply: 5,
      lastBook: true,
      opening: { eco: 'C50', name: 'Italian Game', pgn: '' },
    });
    expect(r.el).toBe('Τελευταία κίνηση θεωρίας (C50 Italian Game). Αναπτύσσει τον αξιωματικό στο c4.');
    // η κεφαλίδα λέει ήδη «Θεωρία»: μόνο τι κάνει η κίνηση
    expect(c(START_FEN, 'e2e4', { cls: 'book', phase: 'opening', ply: 1 }).en).toBe('Takes the centre with the pawn on e4.');
  });
});

describe('coach: λάθη', () => {
  it('επιτρέπει πιρούνι — και τι ήταν καλύτερο (χωρίς «σωστή ιδέα» σε σοβαρό λάθος)', () => {
    const r = c('r2k4/8/8/1N6/8/8/8/4K3 b - - 0 1', 'd8e8', { cls: 'blunder', reply: ['b5c7', 'e8d8', 'c7a8', 'd8c8'], best: ['d8d7'], before: { cp: 0, mate: null }, after: { cp: 500, mate: null } });
    expect(r.el).toBe('Επιτρέπει πιρούνι: το ⟨Nc7+⟩ χτυπά τον βασιλιά και τον πύργο. Καλύτερο ήταν το ⟨Kd7⟩.');
  });

  it('αφήνει κομμάτι ανυπεράσπιστο', () => {
    const r = c('4k3/8/8/3p4/8/8/3N4/4K3 w - - 0 1', 'd2e4', { cls: 'blunder', reply: ['d5e4', 'e1e2', 'e8e7'], best: ['d2f3'], after: { cp: -300, mate: null } });
    expect(r.key).toBe('hanging');
    expect(r.el.startsWith('Αφήνει τον ίππο στο e4 ανυπεράσπιστο — το ⟨dxe4⟩ τον κερδίζει.')).toBe(true);
    expect(r.en.startsWith('Leaves the knight on e4 undefended — ⟨dxe4⟩ wins it.')).toBe(true);
  });

  it('καλύτερος τρόπος να πάρεις στο ίδιο τετράγωνο', () => {
    const r = c('4k3/8/8/8/3p4/4PN2/8/4K3 w - - 0 1', 'f3d4', { cls: 'inaccuracy', best: ['e3d4'], reply: ['e8d7'] });
    expect(r.el).toBe('Είχες καλύτερο τρόπο να πάρεις στο d4 — το ⟨exd4⟩ ήταν πιο δυνατό.');
    expect(r.en).toBe('There was a better way to capture on d4 — ⟨exd4⟩ was stronger.');
  });

  it('σωστό κομμάτι, πιο ενεργό τετράγωνο', () => {
    const r = c('4k3/8/8/8/8/8/8/4KB2 w - - 0 1', 'f1e2', { cls: 'inaccuracy', best: ['f1c4'] });
    expect(r.el).toBe('Σωστή ιδέα να κινήσεις τον αξιωματικό, αλλά το ⟨Bc4⟩ ήταν πιο ενεργό.');
    // ούτε σε ανακρίβεια όταν το κομμάτι μένει να τρώγεται
    const hang = c('4k3/8/8/8/2p5/8/8/4KB2 w - - 0 1', 'f1d3', { cls: 'inaccuracy', best: ['f1e2'], reply: ['c4d3', 'e1d1', 'e8e7'], after: { cp: -250, mate: null } });
    expect(hang.el).toBe('Αφήνει τον αξιωματικό στο d3 ανυπεράσπιστο — το ⟨cxd3⟩ τον κερδίζει. Καλύτερο ήταν το ⟨Be2⟩.');
  });

  it('έχασε δωρεάν πιόνι', () => {
    const r = c('4k3/8/8/4p3/8/5N2/8/4K3 w - - 0 1', 'e1d2', { cls: 'inaccuracy', best: ['f3e5', 'e8e7'], reply: ['e8e7'] });
    expect(r.el).toBe('Έχασες ένα δωρεάν πιόνι στο e5 — το ⟨Nxe5⟩ θα το κέρδιζε.');
    expect(r.en).toBe('You missed a free pawn on e5 — ⟨Nxe5⟩ would have won it.');
  });

  it('δική μου παρτίδα: «εσύ» στις δικές μου κινήσεις, «ο αντίπαλός σου» στις άλλες', () => {
    const fen = '4k3/8/8/4p3/8/5N2/8/4K3 w - - 0 1';
    const o: Partial<CoachInput> = { cls: 'inaccuracy', best: ['f3e5', 'e8e7'], reply: ['e8e7'] };
    expect(c(fen, 'e1d2', { ...o, me: 0 }).en).toBe('You missed a free pawn on e5 — ⟨Nxe5⟩ would have won it.');
    const opp = c(fen, 'e1d2', { ...o, me: 1 });
    expect(opp.en).toBe('Your opponent missed a free pawn on e5 — ⟨Nxe5⟩ would have won it.');
    expect(opp.el).toBe('Ο αντίπαλός σου έχασε ένα δωρεάν πιόνι στο e5 — το ⟨Nxe5⟩ θα το κέρδιζε.');
    const drop = c('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 'h7h6', { cls: 'mistake', best: ['e7e5'], before: { cp: 24, mate: null }, after: { cp: 82, mate: null }, phase: 'opening', ply: 2, me: 0 });
    expect(drop.en).toBe("Your opponent's position goes from equal to slightly worse. ⟨e5⟩ was better, taking the centre.");
    expect(drop.el).toBe('Η θέση του αντιπάλου σου πέφτει από ίση σε λίγο χειρότερη. Καλύτερο ήταν το ⟨e5⟩, για να πιάσει το κέντρο.');
  });

  it('καλύτερη κίνηση: πύργος στην ανοιχτή στήλη', () => {
    const r = c('4k3/pp6/8/8/8/8/PP6/R3K3 w - - 0 1', 'a2a3', { cls: 'inaccuracy', best: ['a1d1'] });
    expect(r.el).toBe('Η καλύτερη κίνηση ήταν το ⟨Rd1⟩, φέρνοντας τον πύργο στην ανοιχτή στήλη d.');
  });

  it('επιτρέπει ματ από αδύναμη 8η γραμμή', () => {
    // ο ίππος έκλεινε τη στήλη a· από το c4 δεν μπορεί να μπει ανάμεσα στην 8η γραμμή
    const r = c('6k1/5ppp/8/n7/8/8/8/R5K1 b - - 0 1', 'a5c4', { cls: 'blunder', reply: ['a1a8'], best: ['h7h6'], after: { cp: null, mate: 1 } });
    expect(r.el).toBe('Επιτρέπει ματ σε 1 — η 8η γραμμή είναι αδύναμη. Καλύτερο ήταν το ⟨h6⟩.');
  });

  it('χάνει ματ σε 1', () => {
    const r = c('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a2', { cls: 'blunder', best: ['a1a8'], before: { cp: null, mate: 1 } });
    expect(r.el).toBe('Υπήρχε ματ: ⟨Ra8#⟩!');
  });

  it('χωρίς συγκεκριμένο λόγο: η θέση χειροτερεύει (από την πλευρά του παίκτη) και η καλύτερη κίνηση', () => {
    const r = c('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 'h7h6', { cls: 'mistake', best: ['e7e5'], before: { cp: 24, mate: null }, after: { cp: 82, mate: null }, phase: 'opening', ply: 2 });
    expect(r.el).toBe('Η θέση σου πέφτει από ίση σε λίγο χειρότερη. Καλύτερο ήταν το ⟨e5⟩, για να πιάσεις το κέντρο.');
    expect(r.en).toBe('Your position goes from equal to slightly worse. ⟨e5⟩ was better, taking the centre.');
  });

  it('χαμένη νίκη', () => {
    const r = c('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a2', { cls: 'missed', best: ['a1a7'], before: { cp: 600, mate: null }, after: { cp: 0, mate: null } });
    expect(r.el.startsWith('Χαμένη νίκη: η θέση σου πέφτει από κερδισμένη σε ίση.')).toBe(true);
    expect(r.en.startsWith('Missed win: your position goes from winning to equal.')).toBe(true);
  });
});

describe('coach: τιμωρία, επαναλήψεις, κείμενο', () => {
  it('τιμωρεί το λάθος του αντιπάλου μόνο όταν κερδίζει κάτι', () => {
    const fen = '4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1';
    expect(c(fen, 'd1d5', { reply: ['e8e7'], prev: { uci: 'c7d5', capture: false, nag: 4 } }).el).toBe('Τιμωρεί το λάθος του αντιπάλου. Παίρνει δωρεάν τον ίππο στο d5.');
    // απλή κίνηση σε ίση θέση: όχι «τιμωρία»
    expect(c(fen, 'e1e2', { prev: { uci: 'c7d5', capture: false, nag: 2 } }).key).toBe('best');
  });

  it('διάλειμμα: ένα συνηθισμένο θέμα ξαναλέγεται μετά από COOLDOWN κινήσεις του παίκτη, με άλλη διατύπωση', () => {
    const mem = coachMemory();
    const dev = (uci: string) => c(START_FEN, uci, { phase: 'opening', ply: 1 }, mem);
    expect(dev('g1f3').el).toBe('Αναπτύσσει τον ίππο στο f3.');
    // αμέσως μετά: σιωπή (όχι ξανά «Αναπτύσσει…»)
    expect(dev('b1c3')).toEqual({ key: 'best', el: '', en: '' });
    for (let i = 2; i < COOLDOWN; i++) dev('e2e3');
    expect(dev('b1c3').el).toBe('Ο ίππος βγαίνει στο c3.');
    expect(mem.times.get('develop')).toBe(2);
    // κάθε παίκτης έχει τη δική του μνήμη
    expect(c(START_FEN, 'g1f3', { phase: 'opening', ply: 1 }).el).toBe('Αναπτύσσει τον ίππο στο f3.');
  });

  it('το ματ στον ορίζοντα λέγεται μία φορά, μετά σιωπή όσο συνεχίζεται', () => {
    const mem = coachMemory();
    const fen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
    expect(c(fen, 'g1f2', { after: { cp: null, mate: 3 } }, mem).el).toBe('Οδηγεί σε ματ σε 3.');
    expect(c(fen, 'g1f2', { after: { cp: null, mate: 2 } }, mem).el).toBe('');
    expect(c(fen, 'a1a8', { after: { cp: null, mate: 0 } }, mem).el).toBe('Ματ!');
  });

  it('κινήσεις μέσα στο κείμενο: κομμάτια και απλό κείμενο', () => {
    const s = 'Είχες καλύτερο τρόπο — το ⟨exd4⟩ ήταν πιο δυνατό.';
    expect(coachSegments(s)).toEqual([{ text: 'Είχες καλύτερο τρόπο — το ' }, { san: 'exd4' }, { text: ' ήταν πιο δυνατό.' }]);
    expect(coachPlain(s)).toBe('Είχες καλύτερο τρόπο — το exd4 ήταν πιο δυνατό.');
    expect(coachPlain('το ⟨Nf3⟩', (x) => x.replace('N', '♘'))).toBe('το ♘f3');
  });

  it('reviewGame: σχόλιο σε κάθε κίνηση της πλευράς που αναλύθηκε', () => {
    const moves = ['e2e4', 'e7e5', 'g1f3'];
    const ev = (ply: number, best: string[]): GameEval => ({ ply, fen: '', cp: 20, mate: null, depth: 12, best: [], bestUci: best });
    const evals = [ev(0, ['e2e4']), ev(1, ['e7e5']), ev(2, ['g1f3']), ev(3, ['b8c6'])];
    const r = reviewGame({ startFen: START_FEN, moves, evals, sides: 'white', bookPlies: 0 });
    expect(r.moves[0].coach?.el).toBe('Πιάνει το κέντρο με το πιόνι στο e4.');
    expect(r.moves[1].coach).toBeNull();
    expect(r.moves[2].coach?.en).toBe('Develops the knight to f3.');
  });
});

describe('coach: μόνο επιβεβαιωμένοι ισχυρισμοί', () => {
  it('ελεύθερο πιόνι μόνο αν αντέχει την απάντηση της μηχανής', () => {
    expect(c('4k3/8/3b4/2p5/3P4/8/8/4K3 w - - 0 1', 'd4c5', { reply: ['d6c5'] }).key).toBe('best');
  });

  it('κάρφωμα μόνο με ουσία (κινδυνεύει το καρφωμένο κομμάτι ή μπορεί να το χτυπήσει πιόνι)', () => {
    expect(c('4k3/1p6/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5').key).toBe('best');
    expect(c('4k3/1p6/2n5/8/3P4/8/8/4KB2 w - - 0 1', 'f1b5').el).toBe('Καρφώνει τον ίππο στο c6 στον βασιλιά.');
  });

  it('«απλοποιεί» όχι στην αναπλήρωση ούτε στην ανταλλαγή πιονιών', () => {
    const fen = '4k3/8/8/4p3/3n4/5N2/8/R3K3 w - - 0 1';
    expect(c(fen, 'f3d4', { reply: ['e5d4'] }).el).toBe('Απλοποιεί με ανταλλαγή, έχοντας υλικό πλεονέκτημα.');
    expect(c(fen, 'f3d4', { reply: ['e5d4'], prev: { uci: 'c6d4', capture: true, nag: 0 } }).key).toBe('recapture');
    expect(c('4k3/8/2p5/3p4/4P3/8/8/R3K3 w - - 0 1', 'e4d5', { reply: ['c6d5'] }).key).toBe('best');
  });

  it('πιρούνι μόνο όταν το κομμάτι που το κάνει δεν απλώς τρώγεται', () => {
    expect(c('r2qk3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'b5c7', { reply: ['d8c7'] }).key).not.toBe('fork');
  });

  it('κομμάτι που «υπερασπίζεται» μόνο ένα καρφωμένο κομμάτι είναι δωρεάν', () => {
    expect(c('3k4/8/3b4/4n3/8/8/4Q3/3RK3 w - - 0 1', 'e2e5', { reply: ['d8c8'] }).el).toBe('Παίρνει δωρεάν τον ίππο στο e5.');
    // χωρίς τον πύργο στο d1 ο αξιωματικός ξαναπαίρνει
    expect(c('3k4/8/3b4/4n3/8/8/4Q3/4K3 w - - 0 1', 'e2e5', { reply: ['d6e5'] }).key).not.toBe('free');
  });
});

describe('coach: νέοι ανιχνευτές', () => {
  it('απειλή ματ, πιρουνιού και κέρδους κομματιού (τι θα έκανε αν ξαναέπαιζε)', () => {
    expect(c('6k1/5ppp/8/8/8/P7/R7/6K1 w - - 0 1', 'a2e2').el).toBe('Απειλεί ματ με το ⟨Re8#⟩.');
    const f = c('r3k3/8/8/8/8/N7/8/4K3 w - - 0 1', 'a3b5');
    expect(f.el).toBe('Στήνει πιρούνι: το ⟨Nc7+⟩ θα χτυπούσε τον βασιλιά και τον πύργο.');
    expect(f.en).toBe('Sets up a fork: ⟨Nc7+⟩ would hit the king and the rook.');
    expect(c('4k3/8/8/8/8/2n5/8/R3K3 w - - 0 1', 'a1a3').el).toBe('Απειλεί τον ίππο στο c3.');
  });

  it('όχι «απειλή» όταν το κομμάτι που απειλείται απλώς παίρνει αυτό που κινήθηκε, ή όταν η απειλή υπήρχε ήδη', () => {
    expect(c('4k3/8/8/8/8/2r5/8/R3K3 w - - 0 1', 'a1a3', { reply: ['c3a3'] }).key).toBe('best');
    // το Qxd5 ήταν ήδη δυνατό πριν από το Ke2
    expect(c('4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1', 'e1e2').key).toBe('best');
  });

  it('μπαταρία βασίλισσας–αξιωματικού προς τον βασιλιά', () => {
    expect(c('6k1/2p2ppp/8/8/8/3B4/8/3QK3 w - - 0 1', 'd1c2').el).toBe('Στήνει μπαταρία βασίλισσας–αξιωματικού προς τον βασιλιά.');
  });

  it('πίεση σε εκτεθειμένο βασιλιά, όταν το επιβεβαιώνει η αξιολόγηση', () => {
    const fen = '2r2rk1/8/8/8/8/1B5Q/8/4R1K1 w - - 0 1';
    expect(c(fen, 'e1e7', { after: { cp: 300, mate: null } }).el).toBe('Ανεβάζει την πίεση στον εκτεθειμένο βασιλιά.');
    expect(c(fen, 'e1e7', { after: { cp: 50, mate: null } }).key).not.toBe('kingAttack');
  });

  it('αγνοεί την απειλή που έστησε ο αντίπαλος', () => {
    const o: Partial<CoachInput> = { cls: 'blunder', reply: ['b5c7', 'e8d8', 'c7a8', 'd8c8'], best: ['e8d7'], after: { cp: 500, mate: null } };
    const fen = 'r3k3/7p/8/1N6/8/8/8/4K3 b - - 0 1';
    const r = c(fen, 'h7h6', { ...o, prev: { uci: 'a3b5', capture: false, nag: 0 }, prevFen: 'r3k3/7p/8/8/8/N7/8/4K3 w - - 0 1' });
    expect(r.key).toBe('ignoresThreat');
    expect(r.el).toBe('Αγνοεί την απειλή που έστησε το ⟨Nb5⟩: το ⟨Nc7+⟩ κάνει πιρούνι στον βασιλιά και στον πύργο. Καλύτερο ήταν το ⟨Kd7⟩.');
    expect(r.en).toBe('Ignores the threat set up by ⟨Nb5⟩: ⟨Nc7+⟩ forks the king and the rook. ⟨Kd7⟩ was better.');
    expect(c(fen, 'h7h6', o).el.startsWith('Αγνοεί την απειλή: το ⟨Nc7+⟩ κάνει πιρούνι')).toBe(true);
  });

  it('ανακαλυπτική επίθεση και διπλό σαχ — όχι όταν ο «στόχος» απλώς ξαναπαίρνει', () => {
    expect(c('4k2r/8/8/8/3N4/8/1B6/4K3 w - - 0 1', 'd4f5', { reply: ['e8f7', 'b2h8', 'f7g6'] }).el).toBe('Ανακαλυπτική επίθεση: ο αξιωματικός στο b2 χτυπά τώρα τον πύργο στο h8.');
    expect(c('4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', 'e4f6').el).toBe('Διπλό σαχ: ο πύργος στο e1 και ο ίππος μαζί!');
    const fen = '4k3/8/8/3p4/4n3/8/3N4/3QK3 w - - 0 1';
    expect(c(fen, 'd2e4', { reply: ['e8e7', 'd1d5', 'e7e6'] }).el).toBe('Ανακαλυπτική επίθεση: η βασίλισσα στο d1 χτυπά τώρα το πιόνι στο d5.');
    expect(c(fen, 'd2e4', { reply: ['d5e4', 'd1d8', 'e8d8'] }).key).not.toBe('discovered');
  });

  it('λάθος που χάνει κομμάτι: λέγεται το κομμάτι, όχι ένα πιόνι που «ανακαλύπτεται» με την ίδια αιχμαλωσία', () => {
    // 6. Bxe5?? fxe5: το πιόνι f6 παίρνει τον αξιωματικό και ανοίγει τη διαγώνιο της βασίλισσας προς το h4
    const r = c('rnbqk1nr/ppp3pp/3b1p2/3pp3/3P1B1P/7N/PPP1PPP1/RN1QKB1R w KQkq - 0 6', 'f4e5', { cls: 'blunder', reply: ['f6e5', 'h3g5', 'd8g5'], best: ['f4g3'], before: { cp: -40, mate: null }, after: { cp: -460, mate: null } });
    expect(r.key).toBe('hanging');
    expect(r.el.startsWith('Χάνει τον αξιωματικό στο e5 από το ⟨fxe5⟩.')).toBe(true);
  });

  it('παγιδευμένο κομμάτι', () => {
    const r = c('4k3/8/8/8/8/8/7P/5K1n w - - 0 1', 'f1g2', { reply: ['e8e7', 'g2h1', 'e7e6'] });
    expect(r.el).toBe('Παγιδεύει τον ίππο στο h1: δεν έχει ασφαλές τετράγωνο.');
    expect(r.en).toBe('Traps the knight on h1: it has no safe square.');
  });

  it('το νήμα της παρτίδας: χτίζει, πιέζει, χάνει ό,τι είχε χτίσει', () => {
    const fen = '4k3/8/8/8/8/8/8/4K3 w - - 0 1';
    expect(c(fen, 'e1d2', { trend: [20, 60, 100], after: { cp: 150, mate: null } }).el).toBe('Χτίζει σταδιακά πλεονέκτημα.');
    expect(c(fen, 'e1d2', { trend: [160, 200, 240], after: { cp: 300, mate: null } }).el).toBe('Αυξάνει την πίεση.');
    // όχι όταν η άνοδος δεν είναι σταθερή
    expect(c(fen, 'e1d2', { trend: [20, 200, 60], after: { cp: 150, mate: null } }).el).toBe('');
    const lost = c(fen, 'e1d2', { cls: 'mistake', trend: [150, 180, 200], before: { cp: 200, mate: null }, after: { cp: 30, mate: null } });
    expect(lost.key).toBe('trendLost');
    expect(lost.el).toBe('Χάνει το πλεονέκτημα που είχε χτίσει: η θέση σου πέφτει από καθαρά καλύτερη σε ίση.');
    // από την πλευρά των μαύρων: οι αξιολογήσεις είναι από την πλευρά των λευκών
    expect(c('4k3/8/8/8/8/8/8/4K3 b - - 0 1', 'e8d7', { trend: [-20, -60, -100], after: { cp: -150, mate: null } }).el).toBe('Χτίζει σταδιακά πλεονέκτημα.');
  });

  it('η θέση με λέξεις, όχι με αριθμούς', () => {
    expect(evalBand({ cp: 5947, mate: null }, 1).el).toBe('κερδισμένη');
    expect(evalBand({ cp: 130, mate: null }, -1).el).toBe('καθαρά χειρότερη');
    expect(evalBand({ cp: null, mate: -3 }, -1).en).toBe('winning');
    expect(evalBand({ cp: 10, mate: null }, 1).el).toBe('ίση');
  });
});
