// eslint-disable-next-line import-js/no-extraneous-dependencies
import { describe, expect, it } from 'vitest';

import { computeKeepRanges, totalDuration } from './blackRanges.js';

describe('computeKeepRanges', () => {
  it('keeps the whole file when nothing is black', () => {
    expect(computeKeepRanges([], 60)).toStrictEqual([{ start: 0, end: 60 }]);
  });

  it('removes a black section in the middle', () => {
    expect(computeKeepRanges([{ start: 20, end: 30 }], 60)).toStrictEqual([
      { start: 0, end: 20 },
      { start: 30, end: 60 },
    ]);
  });

  it('removes a black tail left by a scope that was never switched off', () => {
    expect(computeKeepRanges([{ start: 540, end: 900 }], 900)).toStrictEqual([
      { start: 0, end: 540 },
    ]);
  });

  it('removes black at the very start', () => {
    expect(computeKeepRanges([{ start: 0, end: 12 }], 60)).toStrictEqual([
      { start: 12, end: 60 },
    ]);
  });

  it('returns nothing when the whole file is black', () => {
    expect(computeKeepRanges([{ start: 0, end: 60 }], 60)).toStrictEqual([]);
  });

  it('ignores black shorter than the minimum, so a blink is not a cut', () => {
    expect(computeKeepRanges([{ start: 20, end: 20.5 }], 60)).toStrictEqual([
      { start: 0, end: 60 },
    ]);
  });

  it('honours an explicit minimum black duration', () => {
    expect(computeKeepRanges([{ start: 20, end: 23 }], 60, { minBlackDuration: 5 })).toStrictEqual([
      { start: 0, end: 60 },
    ]);
  });

  it('drops a keep sliver too short to be worth a segment', () => {
    expect(computeKeepRanges([{ start: 0, end: 10 }, { start: 10.4, end: 60 }], 60)).toStrictEqual([]);
  });

  it('keeps a sliver when the caller asks for no minimum', () => {
    expect(computeKeepRanges(
      [{ start: 0, end: 10 }, { start: 10.4, end: 60 }],
      60,
      { minKeepDuration: 0 },
    )).toStrictEqual([{ start: 10, end: 10.4 }]);
  });

  it('merges overlapping black ranges rather than producing an empty keep', () => {
    expect(computeKeepRanges([{ start: 20, end: 40 }, { start: 30, end: 50 }], 60)).toStrictEqual([
      { start: 0, end: 20 },
      { start: 50, end: 60 },
    ]);
  });

  it('merges ranges that touch exactly', () => {
    expect(computeKeepRanges([{ start: 20, end: 30 }, { start: 30, end: 40 }], 60)).toStrictEqual([
      { start: 0, end: 20 },
      { start: 40, end: 60 },
    ]);
  });

  it('accepts ranges out of order', () => {
    expect(computeKeepRanges([{ start: 40, end: 50 }, { start: 10, end: 20 }], 60)).toStrictEqual([
      { start: 0, end: 10 },
      { start: 20, end: 40 },
      { start: 50, end: 60 },
    ]);
  });

  it('clamps a range that runs past the end of the file', () => {
    expect(computeKeepRanges([{ start: 50, end: 10_000 }], 60)).toStrictEqual([
      { start: 0, end: 50 },
    ]);
  });

  it('ignores a zero-length range', () => {
    expect(computeKeepRanges([{ start: 20, end: 20 }], 60)).toStrictEqual([
      { start: 0, end: 60 },
    ]);
  });

  it('ignores a reversed range instead of inverting it', () => {
    expect(computeKeepRanges([{ start: 30, end: 20 }], 60)).toStrictEqual([
      { start: 0, end: 60 },
    ]);
  });

  it('ignores a NaN range rather than producing NaN cut points', () => {
    expect(computeKeepRanges([{ start: NaN, end: 30 }], 60)).toStrictEqual([
      { start: 0, end: 60 },
    ]);
  });

  // With no minimum black duration, nothing downstream filters out a malformed
  // range, so these pin the guards in normaliseRanges itself.
  it('ignores a zero-length range even with no minimum black duration', () => {
    expect(computeKeepRanges([{ start: 20, end: 20 }], 60, { minBlackDuration: 0 })).toStrictEqual([
      { start: 0, end: 60 },
    ]);
  });

  it('ignores a reversed range even with no minimum black duration', () => {
    expect(computeKeepRanges([{ start: 30, end: 20 }], 60, { minBlackDuration: 0 })).toStrictEqual([
      { start: 0, end: 60 },
    ]);
  });

  it('clamps a range that starts before the file even with no minimum', () => {
    expect(computeKeepRanges([{ start: -50, end: 10 }], 60, { minBlackDuration: 0 })).toStrictEqual([
      { start: 10, end: 60 },
    ]);
  });

  it('merges two black ranges that overlap into one, with no minimum', () => {
    expect(computeKeepRanges(
      [{ start: 20, end: 40 }, { start: 25, end: 30 }],
      60,
      { minBlackDuration: 0, minKeepDuration: 0 },
    )).toStrictEqual([
      { start: 0, end: 20 },
      { start: 40, end: 60 },
    ]);
  });

  it('ignores a black range that lies entirely past the end of the file', () => {
    expect(computeKeepRanges([{ start: 80, end: 90 }], 60, { minBlackDuration: 0 })).toStrictEqual([
      { start: 0, end: 60 },
    ]);
  });

  it('returns nothing for a file of unknown duration', () => {
    expect(computeKeepRanges([{ start: 20, end: 30 }], 0)).toStrictEqual([]);
    expect(computeKeepRanges([{ start: 20, end: 30 }], NaN)).toStrictEqual([]);
  });

  it('never returns a range outside the file', () => {
    const keeps = computeKeepRanges([{ start: -50, end: 5 }, { start: 55, end: 120 }], 60);
    for (const { start, end } of keeps) {
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeLessThanOrEqual(60);
      expect(end).toBeGreaterThan(start);
    }
  });
});

describe('totalDuration', () => {
  it('sums the kept time', () => {
    expect(totalDuration([{ start: 0, end: 20 }, { start: 30, end: 60 }])).toBe(50);
  });

  it('is zero for nothing kept', () => {
    expect(totalDuration([])).toBe(0);
  });
});
