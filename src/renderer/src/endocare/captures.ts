/**
The list of stills captured while reviewing a recording.

VisualScopy shows captured images down the side of the player as they are
taken, so the doctor can see what will go in the report without leaving the
video. This holds that list.

It is deliberately in-memory and per-file: the files themselves are the record
(they are written into the procedure folder), and the backend holds the ones
chosen for the report. This is only what the panel shows.
*/

export interface Capture {
  /** Absolute path of the written image. */
  path: string;
  /** Position in the video the still was taken from, in seconds. */
  time: number;
}

/** Enough to review a procedure; beyond this the panel is unusable anyway. */
export const maxCaptures = 200;

/**
Adds a capture, newest first.

Re-capturing the same path replaces the existing entry rather than showing the
image twice, because capturing twice at one timecode overwrites the file.
*/
export function addCapture(captures: readonly Capture[], capture: Capture): Capture[] {
  const withoutDuplicate = captures.filter(({ path }) => path !== capture.path);
  return [capture, ...withoutDuplicate].slice(0, maxCaptures);
}

export function removeCapture(captures: readonly Capture[], path: string): Capture[] {
  return captures.filter((capture) => capture.path !== path);
}

/** The file name alone, for display. Handles both separators. */
export function captureFileName(path: string): string {
  const parts = path.split(/[/\\]/);
  return parts.at(-1) ?? path;
}
