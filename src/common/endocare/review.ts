/**
How far the on-screen back/forward buttons move during review.

Three seconds, chosen with the clinicians in mind rather than from the editing
defaults: a single frame is invisible on a procedure recording, and a doctor
skimming for the moment a polyp came into view wants to cover ground.

This is expected to change once doctors have used it. It is a named constant
so that it changes in one place.
*/
export const reviewSeekSeconds = 3;
