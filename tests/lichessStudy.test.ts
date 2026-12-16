import { describe, expect, it } from 'vitest';
import { lichessStudyPath } from '../src/server/watch.ts';

describe('lichessStudyPath: Lichess study URL or ID to API path', () => {
  it('parses full study URL, chapter URL, trailing slash, fragment, and bare 8-char ID', () => {
    expect(lichessStudyPath('https://lichess.org/study/AbCd1234')).toBe('/api/study/AbCd1234.pgn');
    // a chapter link (what the address bar shows) imports the whole study
    expect(lichessStudyPath(' lichess.org/study/AbCd1234/EfGh5678#12 ')).toBe('/api/study/AbCd1234.pgn');
    expect(lichessStudyPath('https://www.lichess.org/study/AbCd1234/')).toBe('/api/study/AbCd1234.pgn');
    expect(lichessStudyPath('http://lichess.org/study/AbCd1234?foo=bar')).toBe('/api/study/AbCd1234.pgn');
    expect(lichessStudyPath('AbCd1234')).toBe('/api/study/AbCd1234.pgn');
  });

  it('rejects non-study, malformed, or malicious URLs', () => {
    expect(lichessStudyPath('https://lichess.org/AbCd1234')).toBeNull();
    expect(lichessStudyPath('https://evil.example/lichess.org/study/AbCd1234')).toBeNull();
    expect(lichessStudyPath('https://lichess.org/study/short')).toBeNull();
    expect(lichessStudyPath('https://lichess.org/study/AbCd1234/../other')).toBeNull();
    expect(lichessStudyPath('')).toBeNull();
  });
});
