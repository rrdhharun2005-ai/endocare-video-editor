/**
Types shared between the main process and the renderer for the Endocare
layer. Pure declarations only -- no runtime code and no platform globals,
because `src/common` is compiled for both the Node side and the browser
side.

The parsing of launch URLs lives in `src/main/endocare/launchUrl.ts`: it
needs Node's `URL`, and only the main process ever receives one.
*/

/** A validated request to open a procedure, handed over by the parent app. */
export interface ProcedureLaunchRequest {
  /** HIS order id. Identifies the procedure, and the parent app's report. */
  orderId: string;
  /** Patient identifier (MRN) as HIS knows it. */
  patientId: string;
  /** Display name, for the title bar. Never used to build a path. */
  patientName?: string | undefined;
  /** e.g. 'Upper GI Endoscopy'. Advisory: it does not restrict channels. */
  procedureType?: string | undefined;
}
