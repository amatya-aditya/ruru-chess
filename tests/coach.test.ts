/** Coach brain (core/coach.ts): one comment per detector, from positions where the event is checked. */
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
    // without material gain on the line, it is not called a "fork"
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
    // not in the middlegame: quiet good move with nothing new, no comment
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

  it('θεωρία με το όνομα του ανοίγματος χωρίς παραπλανητικό "Last book / Leaves book"', () => {
    const r = c('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'f1c4', {
      cls: 'book',
      phase: 'opening',
      ply: 5,
      lastBook: true,
      opening: { eco: 'C50', name: 'Italian Game', pgn: '' },
    });
    expect(r.el).toBe('Άνοιγμα: C50 Italian Game. Αναπτύσσει τον αξιωματικό στο c4.');
    expect(r.en).toBe('Opening: C50 Italian Game. Develops the bishop to c4.');
    // the header already says "Theory": only what the move does
    expect(c(START_FEN, 'e2e4', { cls: 'book', phase: 'opening', ply: 1 }).en).toBe('Takes the centre with the pawn on e4.');
    // firstOutOfBook does not claim "Leaves the book" / "Βγαίνει από τη θεωρία"
    const out = c('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3', 'g8f6', {
      cls: 'best',
      phase: 'opening',
      ply: 6,
      firstOutOfBook: true,
      opening: { eco: 'C50', name: 'Italian Game', pgn: '' },
    });
    expect(out.el).not.toContain('Βγαίνει από τη θεωρία');
    expect(out.en).not.toContain('Leaves the book');
    expect(out.el).toBe('Αναπτύσσει τον ίππο στο f6.');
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
    expect(r.el.startsWith('Αφήνει τον ίππο στο e4 ανυπεράσπιστο: το ⟨dxe4⟩ τον κερδίζει.')).toBe(true);
    expect(r.en.startsWith('Leaves the knight on e4 undefended: ⟨dxe4⟩ wins it.')).toBe(true);
  });

  it('καλύτερος τρόπος να πάρεις στο ίδιο τετράγωνο', () => {
    const r = c('4k3/8/8/8/3p4/4PN2/8/4K3 w - - 0 1', 'f3d4', { cls: 'inaccuracy', best: ['e3d4'], reply: ['e8d7'] });
    expect(r.el).toBe('Είχες καλύτερο τρόπο να πάρεις στο d4: το ⟨exd4⟩ ήταν πιο δυνατό.');
    expect(r.en).toBe('There was a better way to capture on d4: ⟨exd4⟩ was stronger.');
  });

  it('σωστό κομμάτι, πιο ενεργό τετράγωνο', () => {
    const r = c('4k3/8/8/8/8/8/8/4KB2 w - - 0 1', 'f1e2', { cls: 'inaccuracy', best: ['f1c4'] });
    expect(r.el).toBe('Σωστή ιδέα να κινήσεις τον αξιωματικό, αλλά το ⟨Bc4⟩ ήταν πιο ενεργό.');
    // not even on an inaccuracy when the piece is left hanging
    const hang = c('4k3/8/8/8/2p5/8/8/4KB2 w - - 0 1', 'f1d3', { cls: 'inaccuracy', best: ['f1e2'], reply: ['c4d3', 'e1d1', 'e8e7'], after: { cp: -250, mate: null } });
    expect(hang.el).toBe('Αφήνει τον αξιωματικό στο d3 ανυπεράσπιστο: το ⟨cxd3⟩ τον κερδίζει. Καλύτερο ήταν το ⟨Be2⟩.');
  });

  it('έχασε δωρεάν πιόνι, όχι όταν δέχεται άμεση αντεπίθεση ή povB < 80', () => {
    const r = c('4k3/8/8/4p3/8/5N2/8/4K3 w - - 0 1', 'e1d2', { cls: 'inaccuracy', best: ['f3e5', 'e8e7'], reply: ['e8e7'], before: { cp: 300, mate: null } });
    expect(r.el).toBe('Έχασες ένα δωρεάν πιόνι στο e5: το ⟨Nxe5⟩ θα το κέρδιζε.');
    expect(r.en).toBe('You missed a free pawn on e5: ⟨Nxe5⟩ would have won it.');
    // 24...h5? instead of 24...hxg5 where eval before was +0.13 (povB = -13 < 80) and 25. Nf3 attacks g5 immediately
    const contested = c('8/5pk1/6pp/6P1/8/8/8/6NK b - - 0 24', 'h6h5', {
      cls: 'mistake',
      best: ['h6g5', 'g1f3', 'g7f6'],
      reply: ['g1f3'],
      before: { cp: 13, mate: null },
      after: { cp: 180, mate: null },
    });
    expect(contested.el).not.toContain('δωρεάν');
    expect(contested.en).not.toContain('free pawn');
    expect(contested.el).toContain('Καλύτερο ήταν το ⟨hxg5⟩, παίρνοντας το πιόνι στο g5.');
    expect(contested.en).toContain('⟨hxg5⟩ was better, capturing the pawn on g5.');
    // counter-attacked pawn even when povB >= 100
    const counter = c('8/5pk1/6pp/6P1/8/8/8/6NK b - - 0 24', 'h6h5', {
      cls: 'inaccuracy',
      best: ['h6g5', 'g1f3', 'g7f6'],
      before: { cp: -150, mate: null },
      after: { cp: -20, mate: null },
    });
    expect(counter.el).toBe('Καλύτερο ήταν το ⟨hxg5⟩, παίρνοντας το πιόνι στο g5.');
    // played capture when immediately counter-attacked is not called "for free"
    const playedCounter = c('8/5pk1/6pp/6P1/8/8/8/6NK b - - 0 24', 'h6g5', {
      cls: 'best',
      reply: ['g1f3', 'g7f6'],
      after: { cp: 0, mate: null },
    });
    expect(playedCounter.key).not.toBe('free');
  });

  it('δική μου παρτίδα: «εσύ» στις δικές μου κινήσεις, «ο αντίπαλός σου» στις άλλες', () => {
    const fen = '4k3/8/8/4p3/8/5N2/8/4K3 w - - 0 1';
    const o: Partial<CoachInput> = { cls: 'inaccuracy', best: ['f3e5', 'e8e7'], reply: ['e8e7'], before: { cp: 300, mate: null } };
    expect(c(fen, 'e1d2', { ...o, me: 0 }).en).toBe('You missed a free pawn on e5: ⟨Nxe5⟩ would have won it.');
    const opp = c(fen, 'e1d2', { ...o, me: 1 });
    expect(opp.en).toBe('Your opponent missed a free pawn on e5: ⟨Nxe5⟩ would have won it.');
    expect(opp.el).toBe('Ο αντίπαλός σου έχασε ένα δωρεάν πιόνι στο e5: το ⟨Nxe5⟩ θα το κέρδιζε.');
    const drop = c('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 'h7h6', { cls: 'mistake', best: ['e7e5'], before: { cp: 24, mate: null }, after: { cp: 82, mate: null }, phase: 'opening', ply: 2, me: 0 });
    expect(drop.en).toBe("Your opponent's position goes from equal to slightly worse. ⟨e5⟩ was better, taking the centre.");
    expect(drop.el).toBe('Η θέση του αντιπάλου σου πέφτει από ίση σε λίγο χειρότερη. Καλύτερο ήταν το ⟨e5⟩, για να πιάσει το κέντρο.');
  });

  it('καλύτερη κίνηση: πύργος στην ανοιχτή στήλη', () => {
    const r = c('4k3/pp6/8/8/8/8/PP6/R3K3 w - - 0 1', 'a2a3', { cls: 'inaccuracy', best: ['a1d1'] });
    expect(r.el).toBe('Η καλύτερη κίνηση ήταν το ⟨Rd1⟩, φέρνοντας τον πύργο στην ανοιχτή στήλη d.');
  });

  it('επιτρέπει ματ από αδύναμη τελευταία γραμμή', () => {
    // the knight was blocking the a-file; from c4 it cannot interpose on the 8th rank
    const r = c('6k1/5ppp/8/n7/8/8/8/R5K1 b - - 0 1', 'a5c4', { cls: 'blunder', reply: ['a1a8'], best: ['h7h6'], after: { cp: null, mate: 1 } });
    expect(r.el).toBe('Επιτρέπει ματ σε 1: η τελευταία γραμμή είναι αδύναμη. Καλύτερο ήταν το ⟨h6⟩.');
    expect(r.en).toBe('Allows mate in 1: the back rank is weak. ⟨h6⟩ was better.');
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
    // simple move in an equal position: not "punishment"
    expect(c(fen, 'e1e2', { prev: { uci: 'c7d5', capture: false, nag: 2 } }).key).toBe('best');
  });

  it('διάλειμμα: ένα συνηθισμένο θέμα ξαναλέγεται μετά από COOLDOWN κινήσεις του παίκτη, με άλλη διατύπωση', () => {
    const mem = coachMemory();
    const dev = (uci: string) => c(START_FEN, uci, { phase: 'opening', ply: 1 }, mem);
    expect(dev('g1f3').el).toBe('Αναπτύσσει τον ίππο στο f3.');
    // immediately after: silence (not "Develops..." again)
    expect(dev('b1c3')).toEqual({ key: 'best', el: '', en: '' });
    for (let i = 2; i < COOLDOWN; i++) dev('e2e3');
    expect(dev('b1c3').el).toBe('Ο ίππος βγαίνει στο c3.');
    expect(mem.times.get('develop')).toBe(2);
    // each player has their own memory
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
    // without the rook on d1 the bishop recaptures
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
    // Qxd5 was already possible before Ke2
    expect(c('4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1', 'e1e2').key).toBe('best');
  });

  it('μπαταρία βασίλισσας και αξιωματικού προς τον βασιλιά', () => {
    const r = c('6k1/2p2ppp/8/8/8/3B4/8/3QK3 w - - 0 1', 'd1c2');
    expect(r.el).toBe('Στήνει μπαταρία βασίλισσας και αξιωματικού προς τον βασιλιά.');
    expect(r.en).toBe('Lines up a queen-bishop battery against the king.');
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
    // 6. Bxe5?? fxe5: the f6 pawn captures the bishop and opens the queen's diagonal toward h4
    const r = c('rnbqk1nr/ppp3pp/3b1p2/3pp3/3P1B1P/7N/PPP1PPP1/RN1QKB1R w KQkq - 0 6', 'f4e5', { cls: 'blunder', reply: ['f6e5', 'h3g5', 'g8f6'], best: ['f4g3'], before: { cp: -40, mate: null }, after: { cp: -460, mate: null } });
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
    // not when the rise is not sustained
    expect(c(fen, 'e1d2', { trend: [20, 200, 60], after: { cp: 150, mate: null } }).el).toBe('');
    const lost = c(fen, 'e1d2', { cls: 'mistake', trend: [150, 180, 200], before: { cp: 200, mate: null }, after: { cp: 30, mate: null } });
    expect(lost.key).toBe('trendLost');
    expect(lost.el).toBe('Χάνει το πλεονέκτημα που είχε χτίσει: η θέση σου πέφτει από καθαρά καλύτερη σε ίση.');
    // from Black's perspective: evaluations are from White's side
    expect(c('4k3/8/8/8/8/8/8/4K3 b - - 0 1', 'e8d7', { trend: [-20, -60, -100], after: { cp: -150, mate: null } }).el).toBe('Χτίζει σταδιακά πλεονέκτημα.');
  });

  it('η θέση με λέξεις, όχι με αριθμούς', () => {
    expect(evalBand({ cp: 5947, mate: null }, 1).el).toBe('κερδισμένη');
    expect(evalBand({ cp: 130, mate: null }, -1).el).toBe('καθαρά χειρότερη');
    expect(evalBand({ cp: null, mate: -3 }, -1).en).toBe('winning');
    expect(evalBand({ cp: 10, mate: null }, 1).el).toBe('ίση');
  });
});

describe('coach: βελτιώσεις v4.2', () => {
  it('δεν αναφέρει απειλή από κομμάτι που τρώγεται αμέσως (18. axb5 axb5)', () => {
    // White plays axb5, Black replies axb5 immediately: must not claim "Takes aim at the knight on c6"
    const r = c('4k3/8/p1n5/1p6/P7/8/8/4K3 w - - 0 18', 'a4b5', { reply: ['a6b5'] });
    expect(r.key).not.toBe('threatWin');
    expect(r.en).not.toContain('knight on c6');
    expect(r.el).not.toContain('ίππο στο c6');
  });

  it('καμία μηχανική φράση "The engine prefers" / "Η μηχανή προτιμά"', () => {
    const mem = coachMemory();
    const fen = '4k3/8/8/8/8/8/P7/4K3 w - - 0 30';
    for (let i = 0; i < 6; i++) {
      const r = c(fen, 'e1d1', { cls: 'mistake', best: ['e1f1'], before: { cp: 0, mate: null }, after: { cp: -180, mate: null } }, mem);
      expect(r.el).not.toContain('Η μηχανή προτιμά');
      expect(r.en).not.toContain('The engine prefers');
    }
  });

  it('ενεργοποίηση κλεισμένου αξιωματικού (Bh7->Bg8) και πρόκληση ανταλλαγής με Be6', () => {
    // Walled-in Black bishop on h7 (blocked by g6/h6) moving to g8 challenging Be6 (defended by Kg7/Rf8)
    const fenVsBishop = '5r2/6kb/4B1pp/8/8/8/8/6K1 b - - 0 25';
    const played = c(fenVsBishop, 'h7g8', { reply: ['e6g8', 'f8g8'] });
    expect(played.key).toBe('activate');
    expect(played.el).toBe('Ενεργοποιεί τον κλεισμένο αξιωματικό από το h7 και προκαλεί ανταλλαγή με τον αξιωματικό στο e6.');
    expect(played.en).toBe('Activates the passive bishop from h7 and challenges the bishop on e6.');

    // Suggested best move after 21...Rf8?! with Be6 on the board
    const fenBeforeRf8 = '4r3/6kb/4B1pp/8/8/8/8/6K1 b - - 0 21';
    const bestChallenge = c(fenBeforeRf8, 'e8f8', { cls: 'inaccuracy', best: ['h7g8', 'e6g8', 'g7g8'], before: { cp: 0, mate: null }, after: { cp: 100, mate: null } });
    expect(bestChallenge.el).toBe('Καλύτερο ήταν το ⟨Bg8⟩, βγάζοντας τον κλεισμένο αξιωματικό από το h7 για να προκαλέσει τον αξιωματικό στο e6.');
    expect(bestChallenge.en).toBe('⟨Bg8⟩ was better, activating the walled-in bishop on h7 to challenge the bishop on e6.');

    // Simple freeing without an enemy bishop to challenge
    const fenFree = '4r3/6kb/6pp/8/8/8/8/6K1 b - - 0 21';
    const playedFree = c(fenFree, 'h7g8');
    expect(playedFree.el).toBe('Ενεργοποιεί τον κλεισμένο αξιωματικό από το h7.');
    expect(playedFree.en).toBe('Activates the passive bishop from h7.');
    const bestFree = c(fenFree, 'e8f8', { cls: 'inaccuracy', best: ['h7g8'] });
    expect(bestFree.el).toBe('Καλύτερο ήταν το ⟨Bg8⟩, για να βγει ο αξιωματικός από το h7 όπου ήταν κλεισμένος.');
    expect(bestFree.en).toBe('⟨Bg8⟩ was better, freeing the walled-in bishop on h7.');
  });

  it('δυναμικό κεντρικό σπάσιμο με πιόνι (10. d5!) με προτεραιότητα έναντι του trendBuild', () => {
    const fenPiece = 'r1bq1rk1/ppp2ppp/2n1p3/8/2PP4/2N2N2/PP2PPPP/R1BQKB1R w KQ - 0 10';
    const r = c(fenPiece, 'd4d5', { reply: ['c6e5'], trend: [20, 60, 100], after: { cp: 150, mate: null } });
    expect(r.key).toBe('centreBreak');
    expect(r.el).toBe('Χτυπάει δυναμικά στο κέντρο, πιέζοντας τον ίππο στο c6.');
    expect(r.en).toBe('Strikes dynamically in the centre, attacking the knight on c6.');

    // Challenging central pawn structure only (no piece on c6/e6)
    const fenPawn = 'r2q1rk1/ppp2ppp/4p3/8/2PP4/2N2N2/PP2PPPP/R1BQKB1R w KQ - 0 10';
    const r2 = c(fenPawn, 'd4d5', { reply: ['e6d5', 'c4d5'] });
    expect(r2.key).toBe('centreBreak');
    expect(r2.el).toBe('Χτυπάει δυναμικά στο κέντρο και ανοίγει τη θέση.');
    expect(r2.en).toBe('Strikes dynamically in the centre, challenging the pawn structure.');
  });

  it('ανακαλυπτική άμυνα απειλούμενου πιονιού (12. Ne5! με Bg2 -> d5)', () => {
    // d5 is attacked by e6, Nf6, Bb7 (3) and defended by c4, Nc3 (2); 12. Ne5 opens Bg2 to defend d5
    const fen = 'r2q1rk1/pb3ppp/4pn2/3P4/2P5/2N2N2/PP2PPBP/R1BQ1RK1 w - - 0 12';
    const r = c(fen, 'f3e5', {
      cls: 'great',
      reason: { el: 'Η μόνη κίνηση που κρατάει το πλεονέκτημα', en: 'The only move that keeps the advantage' },
      after: { cp: 278, mate: null },
    });
    expect(r.el).toBe('Η μόνη κίνηση που κρατάει το πλεονέκτημα. Ανοίγει τη διαγώνιο για τον αξιωματικό στο g2, που προστατεύει το πιόνι στο d5.');
    expect(r.en).toBe('The only move that keeps the advantage. Opens the diagonal for the bishop on g2 to defend the pawn on d5.');
  });

  it('κίνηση βασιλιά που φεύγει από ίδια διαγώνιο με αντίπαλη βασίλισσα (14. Kh1 μακριά από Qb6)', () => {
    const fen = 'r4rk1/pp3ppp/1q2pn2/3p4/3P4/2N1BN2/PP2QPPP/R4RK1 w - - 0 14';
    const asBest = c(fen, 'a1c1', { cls: 'inaccuracy', best: ['g1h1'], reply: ['a8c8'] });
    expect(asBest.el).toBe('Καλύτερο ήταν το ⟨Kh1⟩, για να φύγει ο βασιλιάς από την ίδια διαγώνιο με τη βασίλισσα στο b6.');
    expect(asBest.en).toBe('⟨Kh1⟩ was better, stepping the king off the same diagonal as the queen on b6.');

    const played = c(fen, 'g1h1');
    expect(played.key).toBe('kingSidestep');
    expect(played.el).toBe('Βγάζει τον βασιλιά από την ίδια διαγώνιο με τη βασίλισσα στο b6.');
    expect(played.en).toBe('Steps the king off the same diagonal as the queen on b6.');
  });

  it('προσωρινή τακτική θυσία 2-3 κινήσεων (30. Nxh5+ gxh5 31. Nf5+)', () => {
    const fen = '8/4qpk1/6p1/7p/3NP3/6N1/8/6K1 w - - 0 30';
    const full = c(fen, 'g3h5', { reply: ['g6h5', 'd4f5', 'g7f8', 'f5e7', 'f8e7'], after: { cp: 500, mate: null } });
    expect(full.key).toBe('tacticalSac');
    expect(full.el).toBe('Τακτική θυσία ίππου που οδηγεί στο ⟨Nf5+⟩ και κερδίζει υλικό.');
    expect(full.en).toBe('A tactical knight sacrifice leading to ⟨Nf5+⟩ and winning material.');

    // Even with a 3-ply line ending on the fork + winning eval
    const shortFork = c(fen, 'g3h5', { reply: ['g6h5', 'd4f5'], after: { cp: 500, mate: null } });
    expect(shortFork.key).toBe('tacticalSac');
    expect(shortFork.el).toBe('Τακτική θυσία ίππου που οδηγεί στο ⟨Nf5+⟩ και κερδίζει υλικό.');
  });

  it('ανεπαρκής υπεράσπιση πιονιού (19...a5? με 2 επιτιθέμενους έναντι 1 υπερασπιστή)', () => {
    const fen = '4k3/p7/1q6/8/8/1N6/3Q4/4K3 b - - 0 19';
    const r = c(fen, 'a7a5', { cls: 'mistake', reply: ['b3a5', 'e8e7', 'a5b3', 'b6d6'], best: ['b6b5'], after: { cp: 220, mate: null } });
    expect(r.key).toBe('hanging');
    expect(r.el.startsWith('Στήνει το πιόνι στο a5: δεν αρκούν οι υπερασπιστές και το ⟨Nxa5⟩ το κερδίζει.')).toBe(true);
    expect(r.en.startsWith('Leaves the pawn on a5 underdefended: ⟨Nxa5⟩ wins it.')).toBe(true);
  });

  it('απειλή ματ στην απάντηση: σταματήσιμη (16...g5?? -> 17. Qe4) vs ασταμάτητη', () => {
    const fen = '3q1rk1/5p2/6pp/8/3Q4/8/2B5/6K1 b - - 0 16';
    const r = c(fen, 'g6g5', { cls: 'blunder', reply: ['d4e4', 'f7f5', 'e4e6'], best: ['d8d4'], before: { cp: 0, mate: null }, after: { cp: 838, mate: null } });
    expect(r.key).toBe('allowsMateAttack');
    expect(r.el.startsWith('Επιτρέπει το ⟨Qe4⟩, που απειλεί ματ με ⟨Qh7#⟩.')).toBe(true);
    expect(r.en.startsWith('Allows ⟨Qe4⟩, threatening mate with ⟨Qh7#⟩.')).toBe(true);
    expect(r.el).not.toContain('ασταμάτητο');
    expect(r.en).not.toContain('unstoppable');

    // truly unstoppable mate-in-1 threat (king boxed in on h8, no legal defense to Qg7#)
    const unstopFen = '7k/p6p/8/8/8/5Q2/7P/6RK b - - 0 1';
    const u = c(unstopFen, 'a7a6', { cls: 'blunder', reply: ['f3f7', 'a6a5', 'f7g7'], best: ['h7h6'], before: { cp: 0, mate: null }, after: { cp: 1000, mate: null } });
    expect(u.key).toBe('allowsMateThreat');
    expect(u.el).toContain('ασταμάτητο ματ');
    expect(u.en).toContain('unstoppable mate');
  });

  it('διώξιμο υπερασπιστή (29...d5?! -> 30. g3 Ne6 31. exd5)', () => {
    const fen = '6k1/8/3p4/8/4Pn2/8/6P1/6K1 b - - 0 29';
    const r = c(fen, 'd6d5', { cls: 'inaccuracy', reply: ['g2g3', 'f4e6', 'e4d5', 'g8f7'], best: ['g8f7'], after: { cp: 180, mate: null } });
    expect(r.key).toBe('allowsDeflect');
    expect(r.el.startsWith('Μετά το ⟨g3⟩, ο ίππος στο f4 διώχνεται και πέφτει το πιόνι στο d5.')).toBe(true);
    expect(r.en.startsWith('After ⟨g3⟩, the knight on f4 is driven away and the pawn on d5 falls.')).toBe(true);
  });

  it('τακτική απώλεια 2 κινήσεων (18...Kh8?? -> 19. Bxb6 cxb6 20. Qxe7)', () => {
    const fen = '5rk1/2p1b1pp/1b6/8/8/4B3/4Q3/6K1 b - - 0 18';
    const r = c(fen, 'g8h8', { cls: 'blunder', reply: ['e3b6', 'c7b6', 'e2e7', 'f8g8'], best: ['b6e3'], before: { cp: 0, mate: null }, after: { cp: 450, mate: null } });
    expect(r.key).toBe('allowsTactic');
    expect(r.el.startsWith('Επιτρέπει το τακτικό ⟨Bxb6⟩ και μετά το ⟨Qxe7⟩ πέφτει ο αξιωματικός στο e7.')).toBe(true);
    expect(r.en.startsWith('Allows the tactical ⟨Bxb6⟩, after which ⟨Qxe7⟩ wins the bishop on e7.')).toBe(true);
  });
});

describe('coach: audit regressions (314 games)', () => {
  it('δεν ισχυρίζεται κέρδος υλικού ή τακτική θυσία σε ατελείωτη ανταλλαγή (22...Rxe1+ & 22. Rfe1)', () => {
    const fenRook = '4r1k1/p2n2pp/1p4q1/2p5/3p2N1/3P1Q2/PP3PPP/R3R1K1 b - - 1 22';
    const r1 = c(fenRook, 'e8e1', {
      cls: 'best',
      reply: ['a1e1', 'h7h5', 'g4e5', 'd7e5', 'f3a8', 'g8h7', 'e1e5'],
      before: { cp: 778, mate: null },
      after: { cp: 770, mate: null },
    });
    expect(r1.key).not.toBe('gain');
    expect(r1.el).not.toContain('Κερδίζει υλικό');

    const fenTrade = '4r1k1/p2n2pp/1p4q1/2p5/3p2N1/3P1Q2/PP3PPP/R4RK1 w - - 0 22';
    const r2 = c(fenTrade, 'f1e1', {
      cls: 'best',
      reply: ['e8e1', 'a1e1', 'h7h5', 'g4e5', 'd7e5', 'f3a8', 'g8h7'],
      before: { cp: 796, mate: null },
      after: { cp: 778, mate: null },
    });
    expect(r2.key).not.toBe('tacticalSac');
  });

  it('δεν λέει τακτική θυσία όταν η πλευρά τρώει ματ (23. Bf1 #-5)', () => {
    const fen = 'r5k1/5p1p/p3p1pQ/1p1b4/8/3BR3/Pq3PPP/2r3K1 w - - 2 23';
    const r = c(fen, 'd3f1', {
      cls: 'good',
      reply: ['c1f1', 'g1f1', 'd5c4', 'e3d3', 'c4d3', 'f1g1', 'b2a1'],
      before: { cp: null, mate: -5 },
      after: { cp: null, mate: -5 },
    });
    expect(r.key).not.toBe('tacticalSac');
    expect(r.el).toBe('');
  });

  it('δεν λέει ανυπεράσπιστο πιόνι στο Ruy Lopez 6. c3 όταν το υλικό ισορροπεί στη γραμμή', () => {
    const fen = 'r1bqk2r/1pppbppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 4 6';
    const r = c(fen, 'c2c3', {
      cls: 'inaccuracy',
      best: ['f1e1', 'b7b5', 'a4b3'],
      reply: ['f6e4', 'f1e1', 'e4c5', 'a4c2', 'e5e4', 'c2e4', 'c5e4', 'e1e4'],
      before: { cp: 46, mate: null },
      after: { cp: -40, mate: null },
      phase: 'opening',
      ply: 11,
    });
    expect(r.key).not.toBe('hanging');
    expect(r.el).not.toContain('ανυπεράσπιστο');
  });

  it('πιρούνι μόνο όταν πέφτει όντως ένας από τους στόχους (όχι 48. Re7+ ή 24...Rxd2)', () => {
    const r1 = c('8/3k1n2/4RP1p/8/7P/2K5/r3p3/8 w - - 3 48', 'e6e7', {
      cls: 'good',
      reply: ['d7d6', 'c3d4', 'f7e5', 'e7e5', 'a2a4', 'd4d3', 'd6e5'],
      after: { cp: -747, mate: null },
      phase: 'endgame',
      ply: 95,
    });
    expect(r1.key).not.toBe('fork');

    const r2 = c('r7/pp2k1p1/3bp2p/3p4/1P1Nn1PP/3BP3/R2B1r2/4K3 b - - 1 24', 'f2d2', {
      cls: 'best',
      reply: ['a2d2', 'e4d2', 'e1d2', 'd6b4', 'd2e2'],
      after: { cp: -400, mate: null },
    });
    expect(r2.key).not.toBe('fork');
  });

  it('δεν αναφέρει ανύπαρκτο κομμάτι σε μελλοντικό τετράγωνο στο allowsTactic (11. Nd4 -> Qc7 Ng6 fxg6)', () => {
    const fen = 'rn1qk2r/1b3pp1/p2bpn1p/1p1pN3/5B2/1NPBP3/PP3PPP/R2QK2R w KQkq - 4 11';
    const r = c(fen, 'b3d4', {
      cls: 'mistake',
      best: ['e5g4', 'd6f4', 'e3f4'],
      reply: ['d8c7', 'e5g6', 'f7g6', 'd4e6', 'c7f7', 'f4d6', 'f7e6'],
      before: { cp: 36, mate: null },
      after: { cp: -163, mate: null },
    });
    expect(r.el).not.toContain('g6');
    expect(r.en).not.toContain('g6');
  });

  it('σωστή φάση: χωρίς kingSidestep/castle στο φινάλε και χωρίς activate στο άνοιγμα (7. Bb3)', () => {
    const ks = c('3r4/ppp1kpp1/6np/8/7P/P1P3P1/1P2RPK1/8 b - - 2 27', 'e7d7', {
      cls: 'good',
      phase: 'endgame',
      ply: 54,
    });
    expect(ks.key).not.toBe('kingSidestep');

    const cas = c('3rk2r/1p4pp/p1pbpp2/8/3PN3/4P3/PPP2PPP/R2R2K1 b k - 3 17', 'e8g8', {
      cls: 'good',
      phase: 'endgame',
      ply: 34,
    });
    expect(cas.key).not.toBe('castle');

    const act = c('r1bqk2r/2ppbppp/p1n2n2/1p2p3/B3P3/5N2/PPPP1PPP/RNBQR1K1 w kq - 0 7', 'a4b3', {
      cls: 'book',
      phase: 'opening',
      ply: 13,
    });
    expect(act.key).not.toBe('activate');
  });

  it('καθαρή στίξη: 0 διπλές άνω-κάτω τελείες σε όνομα ανοίγματος, 0 em/en-dashes, χωρίς ψευδή αδύναμη τελευταία γραμμή σε φινάλε', () => {
    const bk = c('rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 3', 'e4d5', {
      cls: 'book',
      phase: 'opening',
      ply: 5,
      lastBook: true,
      opening: { eco: 'C01', name: 'French Defense: Exchange Variation', pgn: '' },
    });
    expect(bk.el).toBe('Άνοιγμα: C01 French Defense, Exchange Variation.');
    expect(bk.en).toBe('Opening: C01 French Defense, Exchange Variation.');
    expect(bk.el.split(':').length - 1).toBe(1);

    const endMate = c('8/8/8/8/5k1P/5q2/6RK/8 w - - 18 68', 'g2g1', {
      cls: 'mistake',
      best: ['g2g8'],
      reply: ['f3f2', 'h2h1', 'f4f3', 'g1g8', 'f2h4', 'h1g1', 'h4d4'],
      before: { cp: -580, mate: null },
      after: { cp: null, mate: -10 },
      phase: 'endgame',
      ply: 135,
    });
    expect(endMate.el).toBe('Επιτρέπει ματ σε 10. Καλύτερο ήταν το ⟨Rg8⟩.');
    expect(endMate.en).toBe('Allows mate in 10. ⟨Rg8⟩ was better.');
  });

  it('συγκεκριμένες εξηγήσεις σε μεγάλα λάθη: επιτρέπει προαγωγή (44. a6), χάνει δωρεάν κομμάτι (46...Qd5+), χωρίς ασταμάτητο σε promoRun', () => {
    const promo = c('8/7R/4n3/P5p1/6N1/3p2P1/2k2P1P/4K3 w - - 0 44', 'a5a6', {
      cls: 'missed',
      best: ['g4e3', 'c2c1', 'h7d7'],
      reply: ['d3d2', 'e1f1', 'd2d1q', 'f1g2', 'd1g4'],
      before: { cp: 980, mate: null },
      after: { cp: -697, mate: null },
      phase: 'endgame',
      ply: 87,
    });
    expect(promo.key).toBe('allowsPromo');
    expect(promo.el).toContain('προαχθεί');
    expect(promo.en).toContain('promote');

    const missedKt = c('8/7R/P3n3/6p1/6N1/6P1/2k2PKP/3q4 b - - 1 46', 'd1d5', {
      cls: 'blunder',
      best: ['d1g4', 'h7e7', 'g4e4', 'f2f3', 'e6f4', 'g3f4', 'e4e7'],
      reply: ['f2f3', 'd5d2', 'g4f2'],
      before: { cp: -751, mate: null },
      after: { cp: -126, mate: null },
      phase: 'endgame',
      ply: 92,
    });
    expect(missedKt.key).toBe('missedFree');
    expect(missedKt.el).toBe('Έχασες δωρεάν ίππο στο g4: το ⟨Qxg4⟩ θα τον κέρδιζε.');
    expect(missedKt.en).toBe('You missed a free knight on g4: ⟨Qxg4⟩ would have won it.');

    const run = c('8/8/8/P5pp/4P3/5p1k/5P1P/6K1 w - - 2 38', 'a5a6', {
      cls: 'best',
      reply: ['h3g4', 'a6a7', 'h5h4', 'a7a8q', 'g4h5'],
      after: { cp: 1032, mate: null },
      phase: 'endgame',
      ply: 75,
    });
    expect(run.key).toBe('promoRun');
    expect(run.el).not.toContain('ασταμάτητο');
  });
});
