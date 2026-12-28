/**
Parsing of the `endocare-editor://` URLs that launch this app.

The parent app is a web app opened through HIS, so it cannot start an
executable directly. Its "Video Editor" button instead opens a custom
protocol URL; Windows hands that URL to this app as a command-line
argument, either at startup or -- if the editor is already running -- via
Electron's `second-instance` event.

Everything here is pure, so it is tested without launching Electron. The
Electron wiring lives in `src/main/endocare/protocol.ts`.

URL shape:
endocare-editor://procedure?orderId=<his order>&patientId=<mrn>
&patientName=<display>&procedureType=<type>

Only `orderId` and `patientId` are required: they are what the storage
layout and the report association are keyed on. The rest is display detail
that the editor can re-fetch from the API if it is missing.
*/

import type { ProcedureLaunchRequest } from '../../common/endocare/types.js';

export type { ProcedureLaunchRequest } from '../../common/endocare/types.js';

export const ENDOCARE_PROTOCOL = 'endocare-editor';

export class LaunchUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LaunchUrlError';
  }
}

/**
Hard cap on any single field. A protocol URL is attacker-reachable -- any
page in the hospital browser can navigate to `endocare-editor://...` -- so
values are bounded before they reach a filesystem call or a query.
*/
const MAX_FIELD_LENGTH = 200;

function readField(
  params: URLSearchParams,
  name: string,
  { required }: { required: boolean },
): string | undefined {
  const raw = params.get(name);

  if (raw == null || raw.trim() === '') {
    if (required) throw new LaunchUrlError(`${name} is missing`);
    return undefined;
  }

  if (raw.length > MAX_FIELD_LENGTH) {
    throw new LaunchUrlError(
      `${name} is longer than ${MAX_FIELD_LENGTH} characters`,
    );
  }

  // Control characters would corrupt log lines and could smuggle newlines
  // into anything that later formats these values.
  // eslint-disable-next-line no-control-regex
  if (/[\u{0}-\u{1F}\u{7F}]/u.test(raw)) {
    throw new LaunchUrlError(`${name} contains control characters`);
  }

  return raw.trim();
}

/**
  Parse one `endocare-editor://procedure?...` URL.
 *
 * Throws `LaunchUrlError` with a reason the UI can show, rather than
 * returning undefined, because a failed launch from the parent app needs to
 * tell the user *why* -- a silently ignored click looks like a broken button.
 */
export function parseLaunchUrl(url: string): ProcedureLaunchRequest {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new LaunchUrlError(`Not a valid URL: ${url}`);
  }

  // `URL` keeps the trailing colon on the scheme.
  if (parsed.protocol !== `${ENDOCARE_PROTOCOL}:`) {
    throw new LaunchUrlError(
      `Unexpected protocol ${parsed.protocol}, expected ${ENDOCARE_PROTOCOL}:`,
    );
  }

  // For `endocare-editor://procedure?x=1` the action lands in `host`, which
  // the URL parser lowercases. For `endocare-editor:procedure?x=1` (no
  // slashes) it lands in `pathname` instead, so accept both spellings -- the
  // parent app should not have to care which one it emitted.
  const action = (parsed.host || parsed.pathname.replace(/^\/+/, '')).toLowerCase();

  if (action !== 'procedure') {
    throw new LaunchUrlError(
      `Unknown action '${action}', expected 'procedure'`,
    );
  }

  return {
    orderId: readField(parsed.searchParams, 'orderId', { required: true })!,
    patientId: readField(parsed.searchParams, 'patientId', { required: true })!,
    patientName: readField(parsed.searchParams, 'patientName', { required: false }),
    procedureType: readField(parsed.searchParams, 'procedureType', { required: false }),
  };
}

/**
Find a launch URL among process arguments.

Windows appends the URL to argv when it starts the registered handler, and
passes it through `second-instance` when the app is already running. Its
position is not fixed -- Electron's own flags surround it -- so the whole
argument list is scanned rather than a known index read.
*/
export function findLaunchUrlInArgv(argv: readonly string[]): string | undefined {
  return argv.find((arg) => arg.startsWith(`${ENDOCARE_PROTOCOL}://`)
    || arg.startsWith(`${ENDOCARE_PROTOCOL}:`));
}

/**
Build a launch URL. Used by tests, and by the snippet handed to the parent
app team so both sides encode identically.
*/
export function buildLaunchUrl(request: ProcedureLaunchRequest): string {
  const params = new URLSearchParams();
  params.set('orderId', request.orderId);
  params.set('patientId', request.patientId);
  if (request.patientName) params.set('patientName', request.patientName);
  if (request.procedureType) params.set('procedureType', request.procedureType);

  return `${ENDOCARE_PROTOCOL}://procedure?${params.toString()}`;
}
