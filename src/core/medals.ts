/**
 * Game medals: bit i = MEDALS[i]. Bit positions follow the .cbh format (field 0x25) and
 * must not change for compatibility (not verified across large datasets). Display names are
 * Ruru-specific and can change freely; keys must not, as they are written to PGN as [Medals "novelty,tactics"].
 */
export const MEDALS: Array<{ key: string; el: string; en: string }> = [
  { key: 'best', el: 'Κορυφαία παρτίδα', en: 'Standout game' },
  { key: 'decided', el: 'Έκρινε την κατάταξη', en: 'Settled the standings' },
  { key: 'model', el: 'Μάθημα για το άνοιγμα', en: 'Opening lesson' },
  { key: 'novelty', el: 'Νέα ιδέα στο άνοιγμα', en: 'Fresh opening idea' },
  { key: 'pawns', el: 'Σκελετός πιονιών', en: 'Pawn skeleton' },
  { key: 'strategy', el: 'Μακρόπνοο σχέδιο', en: 'Long-range planning' },
  { key: 'tactics', el: 'Παιχνίδι συνδυασμών', en: 'Combination play' },
  { key: 'attack', el: 'Επιθετικό παιχνίδι', en: 'Attacking play' },
  { key: 'sacrifice', el: 'Υλικό για αντάλλαγμα', en: 'Material given up' },
  { key: 'defense', el: 'Γερή αντίσταση', en: 'Tough resistance' },
  { key: 'material', el: 'Ανισορροπία υλικού', en: 'Uneven material' },
  { key: 'pieces', el: 'Δράση κομματιών', en: 'Lively pieces' },
  { key: 'endgame', el: 'Τεχνική στο φινάλε', en: 'Endgame craft' },
  { key: 'tblunder', el: 'Τακτική αβλεψία', en: 'Tactical oversight' },
  { key: 'sblunder', el: 'Στραβό σχέδιο', en: 'Misguided plan' },
  { key: 'user', el: 'Προσωπική σήμανση', en: 'Personal mark' },
];

export function medalsToText(bits: number): string {
  return MEDALS.filter((_, i) => bits & (1 << i))
    .map((m) => m.key)
    .join(',');
}

export function textToMedals(s: string | undefined): number {
  let bits = 0;
  for (const k of (s ?? '').split(/[\s,;]+/)) {
    const i = MEDALS.findIndex((m) => m.key === k.toLowerCase());
    if (i >= 0) bits |= 1 << i;
  }
  return bits;
}

/** Medals are stored in bits 16-31 of the flags column (unsigned positive integer). */
export const medalsOfFlags = (flags: number): number => Math.floor(flags / 65536) & 0xffff;
