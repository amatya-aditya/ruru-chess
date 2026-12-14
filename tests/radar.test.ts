import { describe, expect, it } from 'vitest';
import { computeRadar, type RadarGame } from '../src/core/radar.ts';
import type { MoveClass, MoveReview, Phase } from '../src/core/review.ts';

const mv = (ply: number, phase: Phase, cls: MoveClass, accuracy: number | null, cpLoss = 0): MoveReview =>
  ({ ply, white: ply % 2 === 1, label: `${ply}`, san: 'Nf3', uci: 'g1f3', cls, nag: 0, phase, wcLoss: 0, cpLoss, accuracy, best: null, before: { cp: 0, mate: null }, after: { cp: 0, mate: null }, reason: null, coach: null, reply: null }) as MoveReview;

const game = (moves: MoveReview[]): RadarGame => ({ gameId: 1, title: 'g', color: 'white', result: 'draw', opponentElo: null, moves, evals: [], clocks: [] });

describe('radar', () => {
  it('μόνο οι κινήσεις του παίκτη εκτός θεωρίας· άδειος άξονας = null', () => {
    const r = computeRadar([game([mv(1, 'opening', 'book', null), mv(2, 'middlegame', 'blunder', 0, 900), ...Array.from({ length: 20 }, (_, i) => mv(2 * i + 21, 'middlegame', 'best', 100))])]);
    expect(r.moves).toBe(20);
    expect(r.axes.positional.score).toBe(99);
    expect(r.axes.positional.slips).toBe(0);
    expect(r.axes.endgame.score).toBeNull();
    expect(r.axes.openings.sample).toBe(0);
  });

  it('λίγα δείγματα τραβιούνται προς το συνολικό επίπεδο', () => {
    const many = Array.from({ length: 30 }, (_, i) => mv(2 * i + 21, 'middlegame', 'best', 100));
    const r = computeRadar([game([...many, mv(101, 'endgame', 'blunder', 0, 900)])]);
    // μία κίνηση με ακρίβεια 0 δεν ρίχνει τον άξονα στο 0
    expect(r.axes.endgame.score!).toBeGreaterThan(60);
    expect(r.axes.endgame.score!).toBeLessThan(r.axes.positional.score!);
    expect(r.axes.endgame.confidence).toBe('low');
  });

  it('τα ακριβότερα λάθη, το χειρότερο πρώτο', () => {
    const r = computeRadar([game([mv(21, 'middlegame', 'mistake', 40, 150), mv(23, 'middlegame', 'blunder', 10, 600), mv(25, 'middlegame', 'inaccuracy', 70, 60)])]);
    expect(r.axes.positional.costliest.map((s) => s.ply)).toEqual([23, 21]);
  });
});
