// eslint-disable-next-line import-js/no-extraneous-dependencies
import { describe, expect, it } from 'vitest';

import type { Capture } from './captures';
import { addCapture, captureFileName, maxCaptures, removeCapture } from './captures';

const capture = (path: string, time: number): Capture => ({ path, time });

describe('addCapture', () => {
  it('puts the newest capture first', () => {
    const one = addCapture([], capture('a.jpg', 1));
    const two = addCapture(one, capture('b.jpg', 2));
    expect(two.map(({ path }) => path)).toStrictEqual(['b.jpg', 'a.jpg']);
  });

  it('does not mutate the list it is given', () => {
    const before = [capture('a.jpg', 1)];
    addCapture(before, capture('b.jpg', 2));
    expect(before).toStrictEqual([capture('a.jpg', 1)]);
  });

  it('replaces an entry with the same path instead of showing it twice', () => {
    const existing = [capture('b.jpg', 2), capture('a.jpg', 1)];
    const result = addCapture(existing, capture('a.jpg', 9));
    expect(result).toStrictEqual([capture('a.jpg', 9), capture('b.jpg', 2)]);
  });

  it('keeps two captures taken at the same time from different files', () => {
    const result = addCapture([capture('a.jpg', 5)], capture('b.jpg', 5));
    expect(result).toHaveLength(2);
  });

  it('drops the oldest once the cap is reached', () => {
    let list: Capture[] = [];
    for (let i = 0; i < maxCaptures + 10; i += 1) list = addCapture(list, capture(`${i}.jpg`, i));
    expect(list).toHaveLength(maxCaptures);
    expect(list[0]!.path).toBe(`${maxCaptures + 9}.jpg`);
    expect(list.at(-1)!.path).toBe('10.jpg');
  });
});

describe('removeCapture', () => {
  it('removes only the named capture', () => {
    const list = [capture('a.jpg', 1), capture('b.jpg', 2)];
    expect(removeCapture(list, 'a.jpg')).toStrictEqual([capture('b.jpg', 2)]);
  });

  it('leaves the list alone when the path is not there', () => {
    const list = [capture('a.jpg', 1)];
    expect(removeCapture(list, 'nope.jpg')).toStrictEqual(list);
  });
});

describe('captureFileName', () => {
  it('takes the name from a Windows path', () => {
    expect(captureFileName(String.raw`D:\cases\mrn-1\ugi\shot-0001.jpg`)).toBe('shot-0001.jpg');
  });

  it('takes the name from a POSIX path', () => {
    expect(captureFileName('/cases/mrn-1/ugi/shot-0001.jpg')).toBe('shot-0001.jpg');
  });

  it('returns a bare name unchanged', () => {
    expect(captureFileName('shot.jpg')).toBe('shot.jpg');
  });
});
