// eslint-disable-next-line import-js/no-extraneous-dependencies
import { describe, expect, test } from 'vitest';

import { brandPostProcessor, productName } from './brand.js';

const run = (s: string) => brandPostProcessor.process(s);

describe('brandPostProcessor', () => {
  test('renames the app in a plain string', () => {
    expect(run('Quit LosslessCut')).toBe(`Quit ${productName}`);
  });

  test('renames every occurrence, not just the first', () => {
    expect(run('LosslessCut and LosslessCut')).toBe(`${productName} and ${productName}`);
  });

  test('renames inside a sentence', () => {
    expect(run("What's new in LosslessCut?")).toBe(`What's new in ${productName}?`);
  });

  test('leaves the project file format alone', () => {
    expect(run('LosslessCut project')).toBe('LosslessCut project');
  });

  test('leaves unrelated strings untouched', () => {
    expect(run('Remove black sections')).toBe('Remove black sections');
  });

  test('handles an empty string', () => {
    expect(run('')).toBe('');
  });

  test('is not stateful across calls, despite the global regex', () => {
    // A /g regex used with .test or .exec keeps lastIndex between calls.
    // String.replace resets it, but assert it rather than assume.
    expect(run('LosslessCut')).toBe(productName);
    expect(run('LosslessCut')).toBe(productName);
    expect(run('LosslessCut')).toBe(productName);
  });

  test('the registered name matches what the options ask for', () => {
    expect(brandPostProcessor.name).toBe('endocareBrand');
    expect(brandPostProcessor.type).toBe('postProcessor');
  });

  test('the product name does not contain the upstream name', () => {
    // Otherwise a rename would be self-referential and could loop.
    expect(productName).not.toContain('LosslessCut');
  });
});

describe('wiring into i18next', () => {
  test('i18next applies it when postProcess names it', async () => {
    const i18n = (await import('i18next')).default.createInstance();
    await i18n
      .use(brandPostProcessor)
      .init({
        lng: 'en',
        fallbackLng: 'en',
        keySeparator: false,
        nsSeparator: false,
        // The same switch src/main/i18nCommon.ts sets.
        postProcess: 'endocareBrand',
        resources: { en: { translation: {} } },
      });

    // Untranslated keys fall back to the key itself, which is the English text.
    expect(i18n.t('Quit LosslessCut')).toBe(`Quit ${productName}`);
    expect(i18n.t('Remove black sections')).toBe('Remove black sections');
  });
});
