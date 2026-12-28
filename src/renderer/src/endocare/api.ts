/**
Client for the Endocare backend (FastAPI), which owns procedures, channel
recordings and captures.

Kept free of React and of Electron globals so it can be tested with a stub
`fetch`. The renderer talks to the backend over HTTP rather than through the
main process because the same service is what the parent app will eventually
read from.
*/

import type { Channel } from '../../../common/endocare/channels';
import type { ProcedureLaunchRequest } from '../../../common/endocare/types.js';

export interface ChannelDirs {
  channel: Channel;
  label: string;
  /** Path relative to the media root the backend is configured with. */
  relativePath: string;
}

export interface Procedure {
  id: string;
  hisOrderId: string;
  patientId: string;
  patientName?: string | undefined;
  procedureType?: string | undefined;
  startedAt: string;
  endedAt?: string | undefined;
  storagePath: string;
  /** False when the procedure already existed, e.g. after a relaunch. */
  created: boolean;
  channels: ChannelDirs[];
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** Default port of the local backend. Overridden in settings later. */
export const DEFAULT_API_BASE = 'http://127.0.0.1:4100';

interface RawChannel {
  channel: Channel;
  label: string;
  relative_path: string;
}

interface RawProcedure {
  id: string;
  his_order_id: string;
  patient_id: string;
  patient_name: string | null;
  procedure_type: string | null;
  started_at: string;
  ended_at: string | null;
  storage_path: string;
  created: boolean;
  channels: RawChannel[];
}

/**
The backend speaks snake_case (it is Python, and the parent app's own schema
uses snake_case columns). Converting at this one boundary keeps the rest of
the renderer in the camelCase it already uses everywhere else.
*/
function toProcedure(raw: RawProcedure): Procedure {
  return {
    id: raw.id,
    hisOrderId: raw.his_order_id,
    patientId: raw.patient_id,
    patientName: raw.patient_name ?? undefined,
    procedureType: raw.procedure_type ?? undefined,
    startedAt: raw.started_at,
    endedAt: raw.ended_at ?? undefined,
    storagePath: raw.storage_path,
    created: raw.created,
    channels: raw.channels.map((c) => ({
      channel: c.channel,
      label: c.label,
      relativePath: c.relative_path,
    })),
  };
}

async function readError(response: Response): Promise<string> {
  // FastAPI reports validation problems in `detail`, which may be a string or
  // a list of field errors. A procedure must not fail with "[object Object]".
  try {
    const { detail } = await response.json() as { detail?: unknown };
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail)) {
      return detail
        .map((d: unknown) => {
          const entry = d as { loc?: unknown[]; msg?: string };
          const last = Array.isArray(entry.loc) ? entry.loc.at(-1) : undefined;
          // `loc` entries are field names or array indices; anything else is
          // not worth naming in a message a clinician reads.
          const field = typeof last === 'string' || typeof last === 'number'
            ? String(last)
            : undefined;
          return field != null ? `${field}: ${entry.msg}` : entry.msg;
        })
        .filter(Boolean)
        .join('; ');
    }
    if (detail != null) return JSON.stringify(detail);
  } catch {
    // Fall through to the status text below.
  }
  return response.statusText || `HTTP ${response.status}`;
}

export interface ApiOptions {
  baseUrl?: string;
  /** Injected in tests. Defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

/**
Start or re-open a procedure, and create its four channel directories.

Idempotent on the HIS order id, so this is safe to call every time the editor
is launched for a patient -- which is what it is for: the parent app's Video
Editor button can be pressed repeatedly during one procedure.
*/
export async function startProcedure(
  request: ProcedureLaunchRequest,
  options: ApiOptions = {},
): Promise<Procedure> {
  const { baseUrl = DEFAULT_API_BASE, fetchImpl = fetch, signal } = options;

  const response = await fetchImpl(`${baseUrl}/api/procedures`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      his_order_id: request.orderId,
      patient_id: request.patientId,
      patient_name: request.patientName ?? null,
      procedure_type: request.procedureType ?? null,
    }),
    ...(signal != null && { signal }),
  });

  if (!response.ok) throw new ApiError(await readError(response), response.status);

  return toProcedure(await response.json() as RawProcedure);
}

/** Look up a procedure the editor has already started, by HIS order id. */
export async function getProcedureByOrder(
  hisOrderId: string,
  options: ApiOptions = {},
): Promise<Procedure | undefined> {
  const { baseUrl = DEFAULT_API_BASE, fetchImpl = fetch, signal } = options;

  const url = `${baseUrl}/api/procedures/by-order`
    + `?his_order_id=${encodeURIComponent(hisOrderId)}`;

  const response = await fetchImpl(url, { ...(signal != null && { signal }) });

  // A procedure that has not been started yet is an ordinary outcome, not an
  // error the caller should have to catch.
  if (response.status === 404) return undefined;

  if (!response.ok) throw new ApiError(await readError(response), response.status);

  return toProcedure(await response.json() as RawProcedure);
}
