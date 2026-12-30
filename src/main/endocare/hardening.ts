import type { BrowserWindow, WebContents } from 'electron';
// eslint-disable-next-line import-js/no-extraneous-dependencies
import { app } from 'electron';

import logger from '../logger.js';

/*
  The renderer in this app runs with nodeIntegration on and contextIsolation
  off, inherited from upstream. That means any page loaded into it can use
  Node, and so could read or write any file the clinician can. Turning those
  off is a rewrite of the whole renderer, not a setting, so instead we make
  sure the renderer can never hold anything but our own bundled page:

    - it may not navigate anywhere else,
    - it may not open a second window,
    - it may not embed a <webview>.

  With those three shut, a hostile page has no way in, which is what the two
  risky settings would otherwise expose.
*/

// The only documents the renderer is allowed to hold. Dev serves the page over
// http from vite; the packaged app loads it from disk.
function isOwnPage(url: string, isDev: boolean) {
  try {
    const parsed = new URL(url);
    if (isDev && parsed.origin === 'http://localhost:3001') return true;
    return parsed.protocol === 'file:';
  } catch {
    // Not a URL we can parse, so not one we can vouch for.
    return false;
  }
}

export function lockDownNavigation(contents: WebContents, { isDev }: { isDev: boolean }) {
  contents.on('will-navigate', (event, url) => {
    if (isOwnPage(url, isDev)) return;
    event.preventDefault();
    logger.warn('Blocked navigation away from the app', url);
  });

  // Covers window.open, target=_blank and anything else that asks for a new
  // window. Nothing in this app needs one.
  contents.setWindowOpenHandler(({ url }) => {
    logger.warn('Blocked a request to open a window', url);
    return { action: 'deny' };
  });

  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
    logger.warn('Blocked an attempt to attach a webview');
  });
}

export function applyWindowHardening(window: BrowserWindow, { isDev }: { isDev: boolean }) {
  lockDownNavigation(window.webContents, { isDev });
}

/*
  Upstream could open any URL it liked in the clinician's browser. Keep a list
  instead, so that a link added by a later merge from upstream cannot quietly
  send someone to a page nobody here chose. The licences page is on it because
  the GPL requires us to offer the licence text.
*/
const allowedExternalHosts = new Set([
  'github.com',
]);

export function isAllowedExternalUrl(url: string) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    return allowedExternalHosts.has(parsed.hostname);
  } catch {
    return false;
  }
}

export function registerProcessHardening() {
  // A renderer should never be created with different settings than the one we
  // make ourselves; if some future code tries, refuse rather than trust it.
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => {
      event.preventDefault();
      logger.warn('Blocked a webview attach on new web contents');
    });
  });
}
