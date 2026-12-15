/** Λεξικό ονομάτων της «Κεφαλίδας»: ευρετήριο από λίστα «Επώνυμο, Όνομα» και αντιστοίχιση ονομάτων που διαβάστηκαν. */
import { describe, expect, it } from 'vitest';
import { buildNameIndex, editDistance, matchName, nameKey, parseNameLine, splitPair } from '../src/core/nameMatch.ts';

const LIST = [
  '﻿Euwe, Max',
  'Euwe, Max',
  'Euwe,Max',
  'Euwe,M',
  'Euwe, Willem',
  'Euwe',
  'Keres, Paul',
  'Keres, Paul',
  'Keres,P',
  'Kasparov, Garry',
  'Kasparov, Garry',
  'Kasparov, Gregory',
  'Capablanca, Jose Raul',
  'Capablanca, José Raúl',
  'Capablanca, José Raúl',
  'Vallejo Pons, Francisco',
  'Polgar, Judit',
  'Polgar, Zsuzsa',
  'Aljechin, Yuri',
  'Van der Wiel, John',
  'Berlin Seniors',
  'Aarhus 1968',
  'Ubijvovk?',
];
const index = buildNameIndex(LIST);
const m = (q: string) => matchName(index, q);

describe('Λεξικό ονομάτων', () => {
  it('κλειδιά και γραμμές της λίστας', () => {
    expect(nameKey('José Raúl')).toBe('joseraul');
    expect(nameKey('Nimzowitsch-')).toBe('nimzowitsch');
    expect(nameKey('Kaspar0v')).toBe('kasparov');
    expect(parseNameLine('Aagaard,Jacob')).toEqual({ surname: 'Aagaard', given: 'Jacob' });
    expect(parseNameLine('Berlin Seniors')).toBeNull();
    expect(parseNameLine('Aarhus 1968')).toBeNull();
    expect(parseNameLine('Ubijvovk?')).toEqual({ surname: 'Ubijvovk', given: '' });
    expect(editDistance('keres', 'kcres', 2)).toBe(1);
    expect(editDistance('kasparov', 'kaspraov', 2)).toBe(1);
    expect(editDistance('abcdef', 'uvwxyz', 2)).toBe(3);
  });

  it('γραφές του ίδιου παίκτη μαζί, η πιο συχνή μένει· τα αρχικά πάνε στον μοναδικό με ίδια αρχικά', () => {
    const euwe = index.surnames.get('euwe')!;
    expect(euwe.map((p) => [p.display, p.count])).toEqual([
      ['Euwe, Max', 4],
      ['Euwe, Willem', 1],
    ]);
    expect(index.surnames.get('capablanca')![0].display).toBe('Capablanca, José Raúl');
    expect(index.surnames.has('berlinseniors')).toBe(false);
  });

  it('πλήρες όνομα και αρχικά: ασφαλής αντιστοιχία', () => {
    expect(m('Euwe, Max')).toMatchObject({ best: 'Euwe, Max', auto: true });
    expect(m('Euwe, M.')).toMatchObject({ best: 'Euwe, Max', auto: true });
    expect(m('Capablanca, Jose Raul')).toMatchObject({ best: 'Capablanca, José Raúl', auto: true });
    expect(m('van der Wiel, J.')).toMatchObject({ best: 'Van der Wiel, John', auto: true });
  });

  it('λάθη ανάγνωσης στο επώνυμο', () => {
    expect(m('Kcres, Paul')).toMatchObject({ best: 'Keres, Paul', auto: true });
    expect(m('Euvve, Max')).toMatchObject({ best: 'Euwe, Max', auto: true });
    expect(m('Kasparnv, Garry')).toMatchObject({ best: 'Kasparov, Garry', auto: true });
  });

  it('δύο παίκτες με τα ίδια αρχικά, ή επώνυμο με πολλούς παίκτες: μόνο προτάσεις', () => {
    expect(m('Kasparov, G.')).toMatchObject({ auto: false, suggestions: ['Kasparov, Garry', 'Kasparov, Gregory'] });
    expect(m('Euwe')).toMatchObject({ best: 'Euwe, Max', auto: false });
  });

  it('μόνο επώνυμο που έχει ένας μόνο παίκτης του λεξικού: το πλήρες όνομά του', () => {
    expect(m('Aljechin')).toEqual({ query: 'Aljechin', best: 'Aljechin, Yuri', auto: true, suggestions: ['Aljechin, Yuri'] });
    expect(m('KERES')).toMatchObject({ best: 'Keres, Paul', auto: true });
    // (με τα συνηθισμένα λάθη του OCR, όχι με άλλα)
    expect(m('Kerez')).toMatchObject({ auto: false });
  });

  it('άλλη διαίρεση του ονόματος: επώνυμο με δύο λέξεις, ανάποδη σειρά', () => {
    expect(m('Pons, Vallejo').best).toBe('Vallejo Pons, Francisco');
    expect(m('Judit, Polgar').best).toBe('Polgar, Judit');
  });

  it('χωρίς αντιστοιχία', () => {
    expect(m('Zzyzx, Q.')).toEqual({ query: 'Zzyzx, Q.', best: '', auto: false, suggestions: [] });
    expect(m('NN').best).toBe('');
  });
});

describe('Δύο παίκτες χωρίς διαχωριστικό', () => {
  it('το λεξικό βρίσκει πού κόβεται η γραμμή', () => {
    const r = splitPair(index, 'Max Euwe Paul Keres');
    expect([r?.white.best, r?.black.best]).toEqual(['Euwe, Max', 'Keres, Paul']);
    const ocr = splitPair(index, 'M. Euvve Paul Kcres');
    expect([ocr?.white.best, ocr?.black.best]).toEqual(['Euwe, Max', 'Keres, Paul']);
    const back = splitPair(index, 'Paul Keres Judit Polgar');
    expect([back?.white.best, back?.black.best]).toEqual(['Keres, Paul', 'Polgar, Judit']);
  });

  it('χωρίς σίγουρους και τους δύο παίκτες, τίποτα', () => {
    expect(splitPair(index, 'Max Euwe Garry Smith')).toBeNull();
    expect(splitPair(index, 'Euwe Smith')).toBeNull();
    expect(splitPair(index, 'Netherlands (9) 1940')).toBeNull();
    expect(splitPair(index, 'A Remarkable sacrifice')).toBeNull();
  });

  it('μόνο επώνυμα: το επώνυμο του λεξικού, όχι σίγουρο, με τους παίκτες του ως προτάσεις', () => {
    const r = splitPair(index, 'Euvve Keres');
    expect(r?.white).toEqual({ query: 'Euwe', best: 'Euwe, Max', auto: false, suggestions: ['Euwe, Max', 'Euwe, Willem'] });
    // (ένας μόνο Keres στο λεξικό: το πλήρες όνομα)
    expect([r?.black.query, r?.black.best, r?.black.auto]).toEqual(['Keres', 'Keres, Paul', true]);
    // (επώνυμο με λάθος που δεν είναι από τα συνηθισμένα του OCR: όχι· ένας παίκτης ολόκληρος, όχι δύο επώνυμα)
    expect(splitPair(index, 'Euwe Kcres')).toBeNull();
    // (λέξη ετικέτας, ίδια λέξη δύο φορές, αρχή ονόματος τόπου: «White Keres», «Baden Baden», «San Sebastian»)
    expect([splitPair(index, 'White Keres'), splitPair(index, 'Keres Keres'), splitPair(index, 'San Keres')]).toEqual([null, null, null]);
    expect(splitPair(index, 'Paul Keres')).toBeNull();
  });
});
