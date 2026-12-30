/**
Registers this app as the handler for `endocare-editor://` URLs and routes
incoming launches to a callback.

The parent Endocare app runs in a browser and cannot start an executable,
so its "Video Editor" button navigates to a custom protocol URL instead.
Three delivery paths have to be covered, and they differ by platform:

- Windows/Linux, app not running: the URL arrives in `process.argv`.
- Windows/Linux, app already running: the first instance receives it
through Electron's `second-instance` event. This is the common case in
an endoscopy suite, where the editor stays open between patients.
- macOS: the `open-url` event, whether or not the app was running.

Parsing and validation live in `src/common/endocare/launchUrl.ts`; this
module is only the Electron plumbing around it.
*/

// eslint-disable-next-line import-js/no-extraneous-dependencies
import { app } from 'electron';
import type { BrowserWindow } from 'electron';
import path from 'node:path';

import {
  ENDOCARE_PROTOCOL,
  findLaunchUrlInArgv,
  LaunchUrlError,
  parseLaunchUrl,
} from './launchUrl.ts';
import type { ProcedureLaunchRequest } from '../../common/endocare/types.js';
import logger from '../logger.ts';

export interface ProtocolHandlerOptions {
  /** Called with a validated launch request. May be called repeatedly. */
  onLaunch: (request: ProcedureLaunchRequest) => void;
  /**
  Called when a URL arrived but could not be used. The window should say
  why: a click in the parent app that does nothing looks like a dead
  button, and the user has no way to see the log during a procedure.
  */
  onLaunchError: (message: string) => void;
  getMainWindow: () => BrowserWindow | undefined;
}

/**
Tell the OS that this executable handles `endocare-editor://`.

In development the executable is Electron itself, so the OS must also be
given the script path -- otherwise clicking the parent app's button would
launch a bare Electron with no app loaded, which looks like a crash.
*/
export function registerProtocol(): boolean {
  const registered = app.isPackaged
    ? app.setAsDefaultProtocolClient(ENDOCARE_PROTOCOL)
    : app.setAsDefaultProtocolClient(ENDOCARE_PROTOCOL, process.execPath, [
      path.resolve(process.argv[1] ?? ''),
    ]);

  if (!registered) {
    // Not fatal: the editor still works when opened by hand. Only the
    // one-click handoff from the parent app is lost, and the user needs to
    // know that rather than discover it mid-procedure.
    logger.warn(`Could not register the ${ENDOCARE_PROTOCOL}:// protocol. `
      + 'Launching from the parent app will not work.');
  }

  return registered;
}

/** Validate one URL and route it, reporting the reason on failure. */
function dispatch(url: string, options: ProtocolHandlerOptions): void {
  try {
    const request = parseLaunchUrl(url);

    // Only the order id. That is enough to trace a handoff end to end, and
    // it is what the parent app's report is keyed on. The patient id is the
    // MRN and the name is the name: neither adds anything to a trace, and
    // the log is a plain file in the user's profile that is read by whoever
    // has the machine and attached to support reports.
    logger.info('Launch request', { orderId: request.orderId });

    options.onLaunch(request);
  } catch (err) {
    if (err instanceof LaunchUrlError) {
      logger.error('Rejected launch URL', err.message);
      options.onLaunchError(err.message);
      return;
    }
    throw err;
  }
}

/** Bring the window forward, so the handoff visibly does something. */
function focusMainWindow(options: ProtocolHandlerOptions): void {
  const mainWindow = options.getMainWindow();
  if (!mainWindow) return;

  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
}

/**
Handle a URL arriving while the app is already running.

Call from the existing `second-instance` handler. Returns true when a
launch URL was found and consumed, so the caller knows not to also treat
the arguments as files to open.
*/
export function handleSecondInstance(
  argv: readonly string[],
  options: ProtocolHandlerOptions,
): boolean {
  const url = findLaunchUrlInArgv(argv);
  if (url == null) return false;

  focusMainWindow(options);
  dispatch(url, options);
  return true;
}

/**
Handle a URL present at startup, and register the macOS `open-url` event.

Returns true when a launch URL was found in the startup arguments, so the
caller can skip its normal "open the files named on the command line" path.
*/
export function handleStartup(options: ProtocolHandlerOptions): boolean {
  // macOS delivers URLs here instead of through argv, at any time.
  app.on('open-url', (event, url) => {
    event.preventDefault();
    focusMainWindow(options);
    dispatch(url, options);
  });

  const url = findLaunchUrlInArgv(process.argv);
  if (url == null) return false;

  dispatch(url, options);
  return true;
}
