import { describe, expect, it } from 'vitest';
import { clockSecs, moveTimes } from '../src/core/moveTimes.ts';

describe('moves table times', () => {
  it('reads clocks', () => {
    expect(clockSecs('0:09:56')).toBe(596);
    expect(clockSecs('9:58.9')).toBeCloseTo(598.9);
    expect(clockSecs('x')).toBeNull();
  });
  it('uses emt, else the same side clock difference', () => {
    const n = (clock: string, emt = '') => ({ clock, emt });
    expect(moveTimes([n('0:10:00'), n('0:10:00'), n('0:09:50'), n('0:09:58'), n('0:09:40', '0:00:03')])).toEqual([null, null, 10, 2, 3]);
  });
});
