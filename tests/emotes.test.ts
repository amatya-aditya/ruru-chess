import { describe, expect, it } from 'vitest';
import { EMOTE_COOLDOWN_MS, EMOTE_RATE_MS, OWL_EMOTES, isOwlEmote } from '../src/core/emotes.ts';

describe('Owl Emotes', () => {
  it('defines exactly 8 unique emotes with Greek and English labels', () => {
    expect(OWL_EMOTES).toHaveLength(8);
    const ids = OWL_EMOTES.map((e) => e.id);
    expect(new Set(ids).size).toBe(8);
    expect(ids).toEqual(['gg', 'wow', 'think', 'blunder', 'laugh', 'cool', 'cry', 'clap']);
    for (const e of OWL_EMOTES) {
      expect(e.el.trim().length).toBeGreaterThan(0);
      expect(e.en.trim().length).toBeGreaterThan(0);
      expect(isOwlEmote(e.id)).toBe(true);
    }
  });

  it('rejects unknown or invalid emote values', () => {
    expect(isOwlEmote('')).toBe(false);
    expect(isOwlEmote('GG')).toBe(false);
    expect(isOwlEmote('party')).toBe(false);
    expect(isOwlEmote(null)).toBe(false);
    expect(isOwlEmote(undefined)).toBe(false);
    expect(isOwlEmote(42)).toBe(false);
    expect(isOwlEmote({})).toBe(false);
    expect(EMOTE_RATE_MS).toBeGreaterThanOrEqual(1000);
    expect(EMOTE_COOLDOWN_MS).toBeGreaterThanOrEqual(EMOTE_RATE_MS);
  });
});
