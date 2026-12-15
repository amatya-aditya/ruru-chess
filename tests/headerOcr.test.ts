/** «Κεφαλίδα» σε σκαναρισμένη σελίδα: οι λέξεις του OCR γίνονται γραμμές, από πάνω προς τα κάτω. */
import { describe, expect, it } from 'vitest';
import { textLines } from '../src/core/headerSnip.ts';
import { padWhite, systemPieces } from '../src/server/books/headerOcr.ts';

describe('Κεφαλίδα από OCR', () => {
  it('οι λέξεις του OCR του λειτουργικού σε γραμμές', () => {
    const w = (text: string, x: number, y: number, width: number) => ({ text, x, y, w: width, h: 14 });
    // (οι γραμμές του OCR έρχονται με όποια σειρά· μία γραμμή κομμένη σε δύο)
    const page = {
      lines: [
        [w('Netherlands', 2, 26, 80), w('(9)', 88, 26, 18), w('1940', 110, 27, 30)],
        [w('Max', 2, 4, 26), w('Euwe', 32, 4, 36), w('-', 72, 5, 6)],
        [w('Paul', 82, 4, 30), w('Keres', 116, 4, 38)],
      ],
    };
    expect(textLines(systemPieces(page))).toEqual(['Max Euwe - Paul Keres', 'Netherlands (9) 1940']);
  });
});

describe('Λευκό περιθώριο', () => {
  it('η εικόνα μπαίνει στο κέντρο, γύρω της λευκό', () => {
    const img = { w: 2, h: 1, px: new Uint8Array([0, 10]) };
    const out = padWhite(img, 1);
    expect([out.w, out.h]).toEqual([4, 3]);
    expect([...out.px]).toEqual([255, 255, 255, 255, 255, 0, 10, 255, 255, 255, 255, 255]);
  });
});
