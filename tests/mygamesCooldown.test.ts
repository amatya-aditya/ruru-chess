import { describe, expect, it } from 'vitest';
import { MANUAL_COOLDOWN_MS, everyMs, syncCooldownSec } from '../src/server/mygames.ts';

describe('«Οι παρτίδες μου»: cooldown χειροκίνητου συγχρονισμού', () => {
  it('χωρίς προηγούμενο συγχρονισμό: αμέσως', () => {
    expect(syncCooldownSec(0, Date.now())).toBe(0);
  });
  it('10″ από την αρχή του προηγούμενου, στρογγυλεμένο προς τα πάνω', () => {
    const t = 1_000_000;
    expect(MANUAL_COOLDOWN_MS).toBe(10_000);
    expect(syncCooldownSec(t, t)).toBe(10);
    expect(syncCooldownSec(t, t + 4_000)).toBe(6);
    expect(syncCooldownSec(t, t + 9_001)).toBe(1);
    expect(syncCooldownSec(t, t + 10_000)).toBe(0);
    expect(syncCooldownSec(t, t + 600_000)).toBe(0);
  });
  it('αυτόματος συγχρονισμός: κάθε `every` λεπτά (1–1440), αλλιώς κάθε 10', () => {
    expect(everyMs({ every: 2 })).toBe(120_000);
    expect(everyMs({ every: 0 })).toBe(600_000);
    expect(everyMs({ every: 'x' })).toBe(600_000);
    expect(everyMs({ every: 99_999 })).toBe(1440 * 60_000);
    expect(everyMs(null)).toBe(600_000);
  });
});
