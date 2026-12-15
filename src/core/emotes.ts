/**
 * Custom Ruru Owl Emotes (zero external assets, pure local SVGs).
 * Shared by Play a Friend, Shared Analysis, and the relay worker.
 */

export interface OwlEmoteDef {
  readonly id: 'gg' | 'wow' | 'think' | 'blunder' | 'laugh' | 'cool' | 'cry' | 'clap';
  readonly el: string;
  readonly en: string;
}

export const OWL_EMOTES: readonly OwlEmoteDef[] = [
  { id: 'gg', el: 'Μπράβο / GG', en: 'GG' },
  { id: 'wow', el: 'Ουάου!', en: 'Wow!' },
  { id: 'think', el: 'Σκέφτομαι…', en: 'Thinking…' },
  { id: 'blunder', el: 'Ωχ! (??)', en: 'Oops! (??)' },
  { id: 'laugh', el: 'Γέλιο', en: 'Haha' },
  { id: 'cool', el: 'Άνετος', en: 'Cool' },
  { id: 'cry', el: 'Κρίμα', en: 'Oh no' },
  { id: 'clap', el: 'Χειροκρότημα', en: 'Well played' },
] as const;

export type OwlEmoteId = (typeof OWL_EMOTES)[number]['id'];

const EMOTE_SET = new Set<string>(OWL_EMOTES.map((e) => e.id));

/** Minimum interval between emotes per sender on the relay (milliseconds). */
export const EMOTE_RATE_MS = 1200;

/** Local UI cooldown after sending an emote (milliseconds). */
export const EMOTE_COOLDOWN_MS = 1500;

/** Validates that a wire value is one of the 8 known Owl Emote IDs. */
export function isOwlEmote(id: unknown): id is OwlEmoteId {
  return typeof id === 'string' && EMOTE_SET.has(id);
}
