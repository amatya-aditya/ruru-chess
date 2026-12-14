import { describe, expect, it } from 'vitest';
import { lichessStudyPath } from '../src/server/watch.ts';

describe('Μελέτη Lichess: link → API path', () => {
  it('όλη η μελέτη, ένα κεφάλαιο, σκέτο id', () => {
    expect(lichessStudyPath('https://lichess.org/study/AbCd1234')).toBe('/api/study/AbCd1234.pgn');
    expect(lichessStudyPath(' lichess.org/study/AbCd1234/EfGh5678#12 ')).toBe('/api/study/AbCd1234/EfGh5678.pgn');
    expect(lichessStudyPath('https://www.lichess.org/study/AbCd1234/')).toBe('/api/study/AbCd1234.pgn');
    expect(lichessStudyPath('AbCd1234')).toBe('/api/study/AbCd1234.pgn');
  });
  it('ό,τι δεν είναι μελέτη: null', () => {
    expect(lichessStudyPath('https://lichess.org/AbCd1234')).toBeNull();
    expect(lichessStudyPath('https://evil.example/lichess.org/study/AbCd1234')).toBeNull();
    expect(lichessStudyPath('https://lichess.org/study/short')).toBeNull();
    expect(lichessStudyPath('')).toBeNull();
  });
});
