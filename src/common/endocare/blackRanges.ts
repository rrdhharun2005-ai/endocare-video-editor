export interface TimeRange {
  start: number;
  end: number;
}

export interface KeepRangeOptions {
  minBlackDuration?: number;
  minKeepDuration?: number;
}

export const DEFAULT_MIN_BLACK_DURATION = 2;

export const DEFAULT_MIN_KEEP_DURATION = 1;

function isFinitePositive(value: number) {
  return Number.isFinite(value) && value > 0;
}

function normaliseRanges(ranges: readonly TimeRange[], duration: number): TimeRange[] {
  const clamped: TimeRange[] = [];

  for (const { start, end } of ranges) {
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const from = Math.max(0, Math.min(start, duration));
    const to = Math.max(0, Math.min(end, duration));
    if (to > from) clamped.push({ start: from, end: to });
  }

  // Sorted, but deliberately not merged: overlapping ranges are handled by the
  // cursor in computeKeepRanges, which only ever moves forwards.
  clamped.sort((a, b) => a.start - b.start || a.end - b.end);

  return clamped;
}

export function computeKeepRanges(
  blackRanges: readonly TimeRange[],
  duration: number,
  options: KeepRangeOptions = {},
): TimeRange[] {
  if (!isFinitePositive(duration)) return [];

  const minBlackDuration = options.minBlackDuration ?? DEFAULT_MIN_BLACK_DURATION;
  const minKeepDuration = options.minKeepDuration ?? DEFAULT_MIN_KEEP_DURATION;

  const blacks = normaliseRanges(blackRanges, duration)
    .filter(({ start, end }) => end - start >= minBlackDuration);

  if (blacks.length === 0) return [{ start: 0, end: duration }];

  const keeps: TimeRange[] = [];
  let cursor = 0;

  for (const { start, end } of blacks) {
    if (start > cursor) keeps.push({ start: cursor, end: start });
    cursor = Math.max(cursor, end);
  }
  if (cursor < duration) keeps.push({ start: cursor, end: duration });

  return keeps.filter(({ start, end }) => end - start >= minKeepDuration);
}

export function totalDuration(ranges: readonly TimeRange[]) {
  return ranges.reduce((sum, { start, end }) => sum + (end - start), 0);
}
