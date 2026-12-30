/*
  Patient folders are named after the MRN, and often carry the patient's name
  too: `mrn-000123__doe-john`. Those paths end up in the log, because every
  ffmpeg and ffprobe command line is logged with its arguments, and the log is
  a plain file in the user's profile that anyone with the machine can read and
  that gets attached to a support report.

  The paths are worth keeping -- without them a log cannot be used to work out
  what went wrong -- so only the identifying segment is replaced. The rest of
  the path, the channel, the timestamp and the file name all survive.
*/

// Matches one patient directory segment, as backend/app/storage.py writes it:
// the `mrn-` stem, then the slug, then optionally `__` and the name slug.
// The slug alphabet there is deliberately narrow (lowercase, digits, hyphen).
const patientDir = /mrn-[a-z0-9-]+(?:__[a-z0-9-]+)?/gi;

export const redactedPatientDir = 'mrn-[redacted]';

/*
  The launch URL carries the MRN and the patient's name as query parameters,
  and the whole argument list is logged on startup and on `second-instance`
  before anything has parsed it. Found by reading a real log rather than by
  a test: the handler that logs the parsed request was careful, the one that
  logs raw argv was not.
*/
const sensitiveParams = /\b(patientId|patientName)=[^&\s'"\]]*/gi;

export const redactedParamValue = '[redacted]';

/** Replace every patient identifier in a line of text. */
export function redactPatientIdentifiers(text: string): string {
  return text
    .replaceAll(patientDir, () => redactedPatientDir)
    .replaceAll(sensitiveParams, (match) => `${match.split('=', 1)[0]}=${redactedParamValue}`);
}
