import { describe, expect, it } from 'vitest';
import { chesscomMonths, freshGames, gameUrl, myGamesOf } from '../src/server/mygames.ts';

describe('«Οι παρτίδες μου»: όλο το ιστορικό', () => {
  const A = 'https://api.chess.com/pub/player/x/games/';
  it('μήνες Chess.com: από τον μήνα του `since` και μετά, με τη σειρά', () => {
    const archives = [`${A}2021/03`, `${A}2020/11`, `${A}2024/01`, 'junk'];
    expect(chesscomMonths(archives, 0)).toEqual(['2020/11', '2021/03', '2024/01']);
    expect(chesscomMonths(archives, Date.UTC(2021, 2, 15))).toEqual(['2021/03', '2024/01']);
    expect(chesscomMonths(archives, Date.UTC(2025, 0, 1))).toEqual([]);
  });
  it('URL παρτίδας: Link (Chess.com) πριν από Site (Lichess)· χωρίς URL null', () => {
    expect(gameUrl('[Event "Live"]\n[Site "Chess.com"]\n[Link "https://www.chess.com/game/live/1"]\n\n1. e4 *')).toBe('https://www.chess.com/game/live/1');
    expect(gameUrl('[Site "https://lichess.org/AbCdEfGh"]\n\n1. e4 *')).toBe('https://lichess.org/AbCdEfGh');
    expect(gameUrl('[Site "Athens"]\n\n1. e4 *')).toBeNull();
  });
  it('όσες είναι ήδη στη βάση (ή διπλές στην ίδια σελίδα) δεν ξαναμπαίνουν· χωρίς URL μπαίνουν', () => {
    const g = (id: string) => `[Site "https://lichess.org/game/${id}"]\n\n1. e4 *`;
    const known = new Set(['https://lichess.org/game/old']);
    expect(freshGames([g('old'), g('new'), g('new'), '[Site "?"]\n\n1. d4 *'], known)).toEqual([g('new'), '[Site "?"]\n\n1. d4 *']);
    expect(known.has('https://lichess.org/game/new')).toBe(true);
  });
  it('πολλοί λογαριασμοί ανά site, χωρισμένοι με κόμμα (χωρίς άκυρους και διπλούς)', () => {
    expect(myGamesOf({ lichess: 'Alpha, beta ,alpha,,bad name', chesscom: 'https://www.chess.com/member/Gamma' })).toEqual({ lichess: ['Alpha', 'beta'], chesscom: ['Gamma'] });
    expect(myGamesOf({ lichess: ' , ' })).toBeNull();
  });
});
