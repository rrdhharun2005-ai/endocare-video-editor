/**
The product name, and an i18next post-processor that applies it.

Dozens of upstream strings name LosslessCut ("Quit LosslessCut", "What's new
in LosslessCut?", and others scattered through settings, export and dialog
help text). Editing each one would mean a large diff against upstream, would
conflict on every merge, and would still miss the ones nobody happened to
look at. Rewriting them in one place as they are translated catches all of
them, including any added later.
*/

export const productName = 'ENDOCARE Video Editor';

const upstreamName = /LosslessCut/g;

/**
Registered with `i18n.use(...)` in both the main and renderer processes, and
switched on by `postProcess` in the shared options.
*/
export const brandPostProcessor = {
  type: 'postProcessor' as const,
  name: 'endocareBrand',
  process: (value: string) => (
    // The project file format is genuinely called a LosslessCut project, and
    // renaming it would suggest the files are not interchangeable.
    // A function replacement, so that a `$` in the name is never taken as a
    // capture-group reference.
    value.includes('LosslessCut project') ? value : value.replaceAll(upstreamName, () => productName)
  ),
};
