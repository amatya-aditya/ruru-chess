/** PDF panel bookmarks: stored per PDF in localStorage, one per page, ordered by page number. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addMark, loadMarks, markLabel, removeMark, renameMark, saveMarks } from '../src/web/books/bookmarks.ts';
import { setLanguage } from '../src/web/i18n.ts';

const A = { name: 'Βιβλίο.pdf', size: 1000 };
const B = { name: 'Βιβλίο.pdf', size: 2000 };
let store: Map<string, string>;

describe('σελιδοδείκτες PDF', () => {
  beforeEach(() => {
    store = new Map();
    globalThis.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    } as Storage;
  });

  it('προσθήκη με τη σειρά των σελίδων· ίδια σελίδα: αλλάζει μόνο το όνομα', () => {
    let m = addMark([], 120, '  Λύσεις ');
    m = addMark(m, 15, 'Ασκήσεις');
    m = addMark(m, 40, '');
    expect(m).toEqual([
      { page: 15, name: 'Ασκήσεις' },
      { page: 40, name: '' },
      { page: 120, name: 'Λύσεις' },
    ]);
    expect(addMark(m, 40, 'Κεφ. 3')).toEqual([
      { page: 15, name: 'Ασκήσεις' },
      { page: 40, name: 'Κεφ. 3' },
      { page: 120, name: 'Λύσεις' },
    ]);
  });

  it('μετονομασία και διαγραφή χωρίς να αλλάζουν οι άλλοι', () => {
    const m = [
      { page: 15, name: 'Ασκήσεις' },
      { page: 120, name: 'Λύσεις' },
    ];
    expect(renameMark(m, 120, ' Απαντήσεις ')).toEqual([
      { page: 15, name: 'Ασκήσεις' },
      { page: 120, name: 'Απαντήσεις' },
    ]);
    expect(removeMark(m, 15)).toEqual([{ page: 120, name: 'Λύσεις' }]);
    expect(m).toHaveLength(2);
  });

  it('κενό όνομα: «Σελίδα N» / «Page N»', () => {
    vi.stubGlobal('document', { documentElement: {} });
    setLanguage('el');
    expect(markLabel({ page: 40, name: '' })).toBe('Σελίδα 40');
    setLanguage('en');
    expect(markLabel({ page: 40, name: '' })).toBe('Page 40');
    expect(markLabel({ page: 40, name: 'Κεφ. 3' })).toBe('Κεφ. 3');
    vi.unstubAllGlobals();
  });

  it('αποθήκευση ανά PDF (όνομα + μέγεθος), και χωρίς σελιδοδείκτες σβήνεται', () => {
    saveMarks(A, [{ page: 15, name: 'Ασκήσεις' }]);
    expect(loadMarks(A)).toEqual([{ page: 15, name: 'Ασκήσεις' }]);
    expect(loadMarks(B)).toEqual([]);
    saveMarks(A, []);
    expect(store.size).toBe(0);
  });

  it('χαλασμένη αποθήκευση: χωρίς σελιδοδείκτες, και άκυρες εγγραφές έξω', () => {
    store.set('kb.pdfMarks:Βιβλίο.pdf:1000', '{όχι json');
    expect(loadMarks(A)).toEqual([]);
    store.set('kb.pdfMarks:Βιβλίο.pdf:1000', JSON.stringify([{ page: 9, name: 'β' }, { page: 0, name: 'x' }, { page: 2.5, name: 'y' }, { page: 3 }, null, { page: 4, name: 'α', extra: 1 }]));
    expect(loadMarks(A)).toEqual([
      { page: 4, name: 'α' },
      { page: 9, name: 'β' },
    ]);
  });
});
