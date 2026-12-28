/**
Deciding what to do when a launch request arrives.

The parent app's Video Editor button can be pressed at any time, including
while another patient's procedure is open in this editor. Getting that wrong
files one patient's video under another patient, so the decision is made by a
pure function here rather than inline in a component.
*/

import type { ProcedureLaunchRequest } from '../../../common/endocare/types.js';
import type { Procedure } from './api';

/** What the editor is doing with the currently open procedure, if any. */
export interface SessionState {
  current?: Procedure | undefined;
  /** True while any channel is being recorded. */
  recording: boolean;
}

/**
`open`: no procedure open, or a different one that is safe to replace.
`alreadyOpen`: the request is for the procedure already open.
`confirmSwitch`: a different patient, and recording is in progress.
*/
export type LaunchDecision = { kind: 'open' }
  | { kind: 'alreadyOpen' }
  | { kind: 'confirmSwitch'; message: string };

/**
Decide how to handle an incoming launch request.

Switching away from a procedure that is being recorded always asks first. The
case it guards is concrete: patient A's colonoscopy is recording, the doctor
opens patient B's report in the parent app and presses Video Editor. Switching
silently would leave A's recording unfinalised and could attribute it to B.
*/
export function decideLaunch(
  state: SessionState,
  request: ProcedureLaunchRequest,
): LaunchDecision {
  const { current } = state;

  if (current == null) return { kind: 'open' };

  // Compared on the HIS order id, not the patient id: the same patient can
  // have two orders, and each is a separate procedure with its own media.
  if (current.hisOrderId === request.orderId) return { kind: 'alreadyOpen' };

  if (state.recording) {
    const who = current.patientName ?? current.patientId;
    return {
      kind: 'confirmSwitch',
      message: `Recording is still in progress for ${who} `
        + `(order ${current.hisOrderId}). `
        + 'Stop that recording before switching to another patient.',
    };
  }

  return { kind: 'open' };
}
