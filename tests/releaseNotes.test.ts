import { describe, expect, it } from 'vitest';
import { RELEASE_NOTES, findReleaseNote, latestReleaseVersion, notesSince, shouldAutoShowReleaseNotes } from '../src/core/releaseNotes.ts';

describe('release notes data and auto-show logic', () => {
  it('has complete bilingual (el & en) user-facing notes for 4.2.0, 4.1.0, 4.0.0, 3.3.0, 3.2.1, 3.2.0, 3.1.0 and 3.0.0', () => {
    expect(RELEASE_NOTES.length).toBeGreaterThanOrEqual(8);
    expect(latestReleaseVersion()).toBe('4.2.0');
    const seen = new Set<string>();
    for (const r of RELEASE_NOTES) {
      expect(seen.has(r.version)).toBe(false);
      seen.add(r.version);
      expect(r.headline.el.trim().length).toBeGreaterThan(0);
      expect(r.headline.en.trim().length).toBeGreaterThan(0);
      expect(r.subtitle.el.trim().length).toBeGreaterThan(0);
      expect(r.subtitle.en.trim().length).toBeGreaterThan(0);
      // patch releases (x.y.1, ...) have fewer sections
      const patch = !r.version.endsWith('.0');
      expect(r.highlights.length).toBeGreaterThanOrEqual(2);
      expect(r.sections.length).toBeGreaterThanOrEqual(patch ? 1 : 3);
      for (const h of r.highlights) {
        expect(h.title.el && h.title.en && h.desc.el && h.desc.en).toBeTruthy();
      }
      for (const s of r.sections) {
        expect(s.title.el && s.title.en).toBeTruthy();
        expect(s.items.length).toBeGreaterThan(0);
        for (const item of s.items) {
          expect(item.title.el && item.title.en && item.desc.el && item.desc.en).toBeTruthy();
        }
      }
    }
    const r42 = findReleaseNote('4.2.0');
    expect(r42.version).toBe('4.2.0');
    expect(r42.devNote?.length).toBeGreaterThanOrEqual(2);
    expect(r42.devNote?.every((p) => p.el.trim() && p.en.trim())).toBe(true);
    const all42Strings = [
      r42.date.el,
      r42.date.en,
      r42.headline.el,
      r42.headline.en,
      r42.subtitle.el,
      r42.subtitle.en,
      ...(r42.devNote ?? []).flatMap((p) => [p.el, p.en]),
      ...r42.highlights.flatMap((h) => [h.title.el, h.title.en, h.desc.el, h.desc.en]),
      ...r42.sections.flatMap((s) => [s.title.el, s.title.en, ...s.items.flatMap((i) => [i.title.el, i.title.en, i.desc.el, i.desc.en])]),
    ];
    for (const text of all42Strings) {
      expect(text).not.toMatch(/[\u2013\u2014]/);
    }
    expect(findReleaseNote('4.1.0').version).toBe('4.1.0');
    expect(findReleaseNote('4.1.0').devNote?.every((p) => p.el.trim() && p.en.trim())).toBe(true);
    expect(findReleaseNote('4.0.0').version).toBe('4.0.0');
    expect(findReleaseNote('4.0.0').devNote?.every((p) => p.el.trim() && p.en.trim())).toBe(true);
    expect(findReleaseNote('3.3.0').version).toBe('3.3.0');
    expect(findReleaseNote('3.3.0').devNote?.every((p) => p.el.trim() && p.en.trim())).toBe(true);
    expect(findReleaseNote('3.2.1').version).toBe('3.2.1');
    expect(findReleaseNote('3.2.0').version).toBe('3.2.0');
    expect(findReleaseNote('3.2.0').sections.flatMap((s) => s.items).filter((i) => i.fromUsers).length).toBe(8);
    expect(findReleaseNote('3.1.0').version).toBe('3.1.0');
    expect(findReleaseNote('3.0.0').version).toBe('3.0.0');
    expect(findReleaseNote('3.1.0-rc1').version).toBe('3.1.0');
    expect(findReleaseNote('9.9.9').version).toBe(latestReleaseVersion());
  });

  it('after an update also lists the versions in between (newest first)', () => {
    const v = (current: string, seen?: string | null) => notesSince(current, seen).map((r) => r.version);
    // from 3.1.0 to 3.2.1: includes 3.2.0
    expect(v('3.2.1', '3.1.0')).toEqual(['3.2.0']);
    expect(v('3.2.1', '3.0.0')).toEqual(['3.2.0', '3.1.0']);
    // from 3.2.0: current version only
    expect(v('3.2.1', '3.2.0')).toEqual([]);
    // unknown previous version: all from the same series
    expect(v('3.2.1', undefined)).toEqual(['3.2.0']);
    expect(v('3.2.1', null)).toEqual(['3.2.0']);
    // same or newer "previous" version (e.g., downgrade): nothing
    expect(v('3.2.1', '3.2.1')).toEqual([]);
    expect(v('3.1.0', '3.2.0')).toEqual([]);
    // from 3.2.0 to 3.3.0: also 3.2.1
    expect(v('3.3.0', '3.2.0')).toEqual(['3.2.1']);
    // from 3.3.0 to 4.0.0: only current; from 3.2.1: also 3.3.0
    expect(v('4.0.0', '3.3.0')).toEqual([]);
    // from 4.0.0 to 4.1.0: only current; from 3.3.0: also 4.0.0
    expect(v('4.1.0', '4.0.0')).toEqual([]);
    expect(v('4.1.0', '3.3.0')).toEqual(['4.0.0']);
    // from 4.1.0 to 4.2.0: only current; from 4.0.0: also 4.1.0
    expect(v('4.2.0', '4.1.0')).toEqual([]);
    expect(v('4.2.0', '4.0.0')).toEqual(['4.1.0']);
  });

  it('auto-shows once after an update and skips popups, already-seen, or brand-new guide runs', () => {
    // upgrade from an older version: opens once
    expect(shouldAutoShowReleaseNotes({ appVersion: '3.1.0', seenVersion: '3.0.0', isPopup: false, guideWelcomeDone: false })).toBe(true);
    // first time without seenVersion, but user already completed the Guide: opens once
    expect(shouldAutoShowReleaseNotes({ appVersion: '3.1.0', seenVersion: undefined, isPopup: false, guideWelcomeDone: true })).toBe(true);
    // brand-new user with the Guide open: does not block "Welcome"
    expect(shouldAutoShowReleaseNotes({ appVersion: '3.1.0', seenVersion: undefined, isPopup: false, guideWelcomeDone: false })).toBe(false);
    // already saw current version: does not reopen
    expect(shouldAutoShowReleaseNotes({ appVersion: '3.1.0', seenVersion: '3.1.0', isPopup: false, guideWelcomeDone: true })).toBe(false);
    // secondary window (popup): never
    expect(shouldAutoShowReleaseNotes({ appVersion: '3.1.0', seenVersion: '3.0.0', isPopup: true, guideWelcomeDone: true })).toBe(false);
    // disabled (e.g., e2e): never
    expect(shouldAutoShowReleaseNotes({ appVersion: '3.1.0', seenVersion: '3.0.0', isPopup: false, off: true, guideWelcomeDone: true })).toBe(false);
  });
});
