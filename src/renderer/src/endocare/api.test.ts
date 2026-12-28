// eslint-disable-next-line import-js/no-extraneous-dependencies
import { describe, expect, it, vi } from 'vitest';

import { ApiError, getProcedureByOrder, startProcedure } from './api';

const RAW_PROCEDURE = {
  id: 'proc-1',
  his_order_id: 'ORD/2026/001',
  patient_id: 'MRN-1',
  patient_name: 'Doe, John',
  procedure_type: 'Upper GI Endoscopy',
  started_at: '2026-12-28T10:30:00Z',
  ended_at: null,
  storage_path: 'mrn-1__doe-john/2026-12-28T103000Z__proc-1',
  created: true,
  channels: [
    { channel: 'ugi', label: 'UGI', relative_path: 'p/ugi' },
    { channel: 'colonoscopy', label: 'Colonoscopy', relative_path: 'p/colonoscopy' },
    { channel: 'biopsy', label: 'Biopsy', relative_path: 'p/biopsy' },
    { channel: 'channel-4', label: 'Channel 4', relative_path: 'p/channel-4' },
  ],
};

/** The parts of Response the client actually reads. */
function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    json: async () => body,
  } as unknown as Response;
}

const LAUNCH = { orderId: 'ORD/2026/001', patientId: 'MRN-1' };

/** The JSON body of the first call, parsed. */
function sentBody(mock: ReturnType<typeof vi.fn<typeof fetch>>): Record<string, unknown> {
  const body = mock.mock.calls[0]?.[1]?.body;
  if (typeof body !== 'string') throw new TypeError('no JSON body was sent');
  return JSON.parse(body) as Record<string, unknown>;
}

describe('startProcedure', () => {
  it('posts the launch identifiers in the shape the backend expects', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(RAW_PROCEDURE));

    await startProcedure(
      { ...LAUNCH, patientName: 'Doe, John', procedureType: 'Upper GI Endoscopy' },
      { baseUrl: 'http://x', fetchImpl },
    );

    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('http://x/api/procedures');
    expect(init?.method).toBe('POST');
    expect(sentBody(fetchImpl)).toStrictEqual({
      his_order_id: 'ORD/2026/001',
      patient_id: 'MRN-1',
      patient_name: 'Doe, John',
      procedure_type: 'Upper GI Endoscopy',
    });
  });

  it('sends null rather than undefined for absent optional fields', async () => {
    // JSON.stringify drops undefined keys, which would make the backend fall
    // back to its own defaults instead of recording "not supplied".
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(RAW_PROCEDURE));

    await startProcedure(LAUNCH, { baseUrl: 'http://x', fetchImpl });

    const body = sentBody(fetchImpl);
    expect(body['patient_name']).toBeNull();
    expect(body['procedure_type']).toBeNull();
  });

  it('converts the response to camelCase', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(RAW_PROCEDURE));

    const procedure = await startProcedure(LAUNCH, { baseUrl: 'http://x', fetchImpl });

    expect(procedure.hisOrderId).toBe('ORD/2026/001');
    expect(procedure.patientId).toBe('MRN-1');
    expect(procedure.storagePath).toContain('doe-john');
    expect(procedure.channels[0]).toStrictEqual({
      channel: 'ugi', label: 'UGI', relativePath: 'p/ugi',
    });
  });

  it('reports all four channels', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(RAW_PROCEDURE));

    const procedure = await startProcedure(LAUNCH, { baseUrl: 'http://x', fetchImpl });

    expect(procedure.channels.map((c) => c.channel)).toStrictEqual([
      'ugi', 'colonoscopy', 'biopsy', 'channel-4',
    ]);
  });

  it('turns a null patient name into undefined', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ ...RAW_PROCEDURE, patient_name: null }),
    );

    const procedure = await startProcedure(LAUNCH, { baseUrl: 'http://x', fetchImpl });

    expect(procedure.patientName).toBeUndefined();
  });

  it('preserves created=false, so a relaunch is distinguishable', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ ...RAW_PROCEDURE, created: false }),
    );

    const procedure = await startProcedure(LAUNCH, { baseUrl: 'http://x', fetchImpl });

    expect(procedure.created).toBe(false);
  });

  describe('errors', () => {
    it('surfaces a string detail', async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
        jsonResponse({ detail: 'MRN contains no usable characters' }, 422),
      );

      await expect(startProcedure(LAUNCH, { baseUrl: 'http://x', fetchImpl }))
        .rejects.toThrow('MRN contains no usable characters');
    });

    it('flattens FastAPI field errors instead of showing [object Object]', async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
        detail: [
          { loc: ['body', 'his_order_id'], msg: 'Field required' },
          { loc: ['body', 'patient_id'], msg: 'Field required' },
        ],
      }, 422));

      await expect(startProcedure(LAUNCH, { baseUrl: 'http://x', fetchImpl }))
        .rejects.toThrow('his_order_id: Field required; patient_id: Field required');
    });

    it('falls back to the status when the body is not JSON', async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        json: async () => { throw new Error('not json'); },
      } as unknown as Response);

      await expect(startProcedure(LAUNCH, { baseUrl: 'http://x', fetchImpl }))
        .rejects.toThrow('Internal Server Error');
    });

    it('carries the status code', async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ detail: 'nope' }, 422));

      await expect(startProcedure(LAUNCH, { baseUrl: 'http://x', fetchImpl }))
        .rejects.toMatchObject({ status: 422, name: 'ApiError' });
    });

    it('propagates a network failure rather than swallowing it', async () => {
      // The backend not running is the likeliest failure in a procedure room.
      const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'));

      await expect(startProcedure(LAUNCH, { baseUrl: 'http://x', fetchImpl }))
        .rejects.toThrow('fetch failed');
    });
  });
});

describe('getProcedureByOrder', () => {
  it('percent-encodes an order id containing slashes', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(RAW_PROCEDURE));

    await getProcedureByOrder('ORD/2026/001', { baseUrl: 'http://x', fetchImpl });

    expect(fetchImpl.mock.calls[0]![0]).toBe(
      'http://x/api/procedures/by-order?his_order_id=ORD%2F2026%2F001',
    );
  });

  it('returns undefined for a procedure that has not started', async () => {
    // Not an error: the editor asks before it starts one.
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ detail: 'no' }, 404));

    const result = await getProcedureByOrder('ORD-X', { baseUrl: 'http://x', fetchImpl });

    expect(result).toBeUndefined();
  });

  it('still throws for other failures', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ detail: 'boom' }, 500));

    await expect(getProcedureByOrder('ORD-X', { baseUrl: 'http://x', fetchImpl }))
      .rejects.toBeInstanceOf(ApiError);
  });
});
