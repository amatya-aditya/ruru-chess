import { describe, expect, it } from 'vitest';
import { nagsOf, tokenize } from '../src/core/bookparse.ts';
import { MENU_NAGS, NAG_GROUPS, NAG_QUALITY, NAG_SYMBOLS, TEXT_TO_NAG, isMoveNag, isNagTextPrefix, isPrefixNag, nagGroup, nagSymbol, qualityNag, sameNag, textToNag } from '../src/core/nag.ts';

describe('σύμβολα (NAG)', () => {
  it('κάθε επιλογή του μενού ανήκει στη σωστή ομάδα και έχει σύμβολο', () => {
    for (const g of MENU_NAGS.move) expect(NAG_GROUPS.move).toContain(g);
    for (const g of MENU_NAGS.prefix) expect(nagGroup(g)).toBe(NAG_GROUPS.prefix);
    for (const g of [...MENU_NAGS.move, ...MENU_NAGS.eval, ...MENU_NAGS.prefix]) expect(nagSymbol(g)).not.toMatch(/^\$/);
    expect(nagGroup(146)).toBe(NAG_GROUPS.novelty);
    expect(nagGroup(999)).toEqual([999]);
  });

  it('παραλλαγές λευκών/μαύρων λογίζονται ίδιο σύμβολο', () => {
    expect(sameNag(40, 41)).toBe(true);
    expect(sameNag(22, 23)).toBe(true);
    expect(sameNag(10, 144)).toBe(false); // "=" evaluation != "=" prefix
    expect(sameNag(1, 3)).toBe(false);
  });

  it('πληκτρολόγηση: προθέματα και τελικά σύμβολα', () => {
    expect(isNagTextPrefix('+')).toBe(true);
    expect(isNagTextPrefix('+/')).toBe(true);
    expect(isNagTextPrefix('!=')).toBe(false);
    expect(textToNag('+/-')).toBe(16);
    expect(textToNag('?!')).toBe(6);
    expect(textToNag('~')).toBe(13);
    expect(textToNag('+')).toBe(0);
  });

  it('κείμενο που δεν είναι σύμβολο δίνει 0, και τα ονόματα του Object.prototype', () => {
    for (const s of ['xyz', 'toString', 'valueOf', 'isPrototypeOf', 'hasOwnProperty', 'constructor', '__proto__']) {
      expect(textToNag(s)).toBe(0);
    }
  });

  it('ποιότητα κίνησης: μόνο τα !! ! !? ?! ? ??, το πρώτο που υπάρχει', () => {
    expect(qualityNag([])).toBe(0);
    expect(qualityNag([14, 146])).toBe(0);
    expect(qualityNag([7])).toBe(0); // □ only move: no color
    expect(qualityNag([16, 4])).toBe(4);
    expect(qualityNag([3, 1])).toBe(3);
    for (const n of [1, 2, 3, 4, 5, 6]) expect(NAG_QUALITY[n]).toBeTruthy();
  });

  it('θέση εμφάνισης: κολλητά στην κίνηση ή πριν από αυτή', () => {
    expect(isMoveNag(22)).toBe(true);
    expect(isMoveNag(14)).toBe(false);
    expect(isPrefixNag(140)).toBe(true);
    expect(isPrefixNag(146)).toBe(false);
  });

  it('ό,τι δείχνει και ό,τι δέχεται το Ruru το διαβάζει και το βιβλίο (οι πίνακες δεν αποκλίνουν)', () => {
    // each symbol attached to the move: belongs to the move, and `nagsOf` returns the same NAG (or the opposite-color variant)
    const read = (sym: string, white: boolean) => {
      const mv = tokenize([{ text: `12.${white ? '' : '..'}Nf3${sym} a6`, main: false }]).find((t) => t.k === 'move');
      expect(mv?.k === 'move' && mv.nags, sym).toBe(sym);
      return mv?.k === 'move' ? nagsOf(mv.nags, white) : [];
    };
    for (const [k, sym] of Object.entries(NAG_SYMBOLS)) {
      const n = Number(k);
      if (isPrefixNag(n)) continue;
      for (const white of [true, false]) expect(read(sym, white).some((m) => sameNag(m, n)), `${sym} → $${n}`).toBe(true);
    }
    for (const [text, n] of Object.entries(TEXT_TO_NAG)) {
      expect(textToNag(text)).toBe(n);
      expect(read(text, true).some((m) => sameNag(m, n)), `${text} → $${n}`).toBe(true);
    }
  });
});
