// eslint-disable-next-line import-js/no-extraneous-dependencies
import { describe, expect, it } from 'vitest';

import type { Procedure } from './api';
import { decideLaunch } from './session';

function procedure(overrides: Partial<Procedure> = {}): Procedure {
  return {
    id: 'proc-1',
    hisOrderId: 'ORD-1',
    patientId: 'MRN-1',
    patientName: 'Doe, John',
    startedAt: '2026-12-28T10:30:00Z',
    storagePath: 'p',
    created: true,
    channels: [],
    ...overrides,
  };
}

const REQUEST = { orderId: 'ORD-2', patientId: 'MRN-2' };

describe('decideLaunch', () => {
  it('opens when nothing is open', () => {
    expect(decideLaunch({ recording: false }, REQUEST))
      .toStrictEqual({ kind: 'open' });
  });

  it('opens when the open procedure is idle', () => {
    expect(decideLaunch({ current: procedure(), recording: false }, REQUEST))
      .toStrictEqual({ kind: 'open' });
  });

  it('reports the same procedure as already open', () => {
    const state = { current: procedure({ hisOrderId: 'ORD-9' }), recording: false };

    expect(decideLaunch(state, { orderId: 'ORD-9', patientId: 'MRN-1' }))
      .toStrictEqual({ kind: 'alreadyOpen' });
  });

  it('treats a relaunch during recording as already open, not a switch', () => {
    // Pressing the button again for the patient being recorded must not
    // interrupt the recording.
    const state = { current: procedure({ hisOrderId: 'ORD-9' }), recording: true };

    expect(decideLaunch(state, { orderId: 'ORD-9', patientId: 'MRN-1' }))
      .toStrictEqual({ kind: 'alreadyOpen' });
  });

  it('refuses to switch patients silently while recording', () => {
    const state = { current: procedure(), recording: true };

    const decision = decideLaunch(state, REQUEST);

    expect(decision.kind).toBe('confirmSwitch');
  });

  it('names the patient still being recorded', () => {
    // The warning has to say who, or the doctor cannot tell what is at risk.
    const state = {
      current: procedure({ patientName: 'Doe, John', hisOrderId: 'ORD-1' }),
      recording: true,
    };

    const decision = decideLaunch(state, REQUEST);

    expect(decision.kind === 'confirmSwitch' && decision.message)
      .toContain('Doe, John');
    expect(decision.kind === 'confirmSwitch' && decision.message)
      .toContain('ORD-1');
  });

  it('falls back to the patient id when no name is known', () => {
    const state = {
      current: procedure({ patientName: undefined, patientId: 'MRN-55' }),
      recording: true,
    };

    const decision = decideLaunch(state, REQUEST);

    expect(decision.kind === 'confirmSwitch' && decision.message)
      .toContain('MRN-55');
  });

  it('distinguishes two orders for the same patient', () => {
    // A patient returning for a second procedure is a different procedure
    // with its own media, even though the patient id matches.
    const state = { current: procedure({ hisOrderId: 'ORD-A' }), recording: false };

    expect(decideLaunch(state, { orderId: 'ORD-B', patientId: 'MRN-1' }))
      .toStrictEqual({ kind: 'open' });
  });
});
