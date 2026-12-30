// eslint-disable-next-line import-js/no-extraneous-dependencies
import { describe, expect, it, vi } from 'vitest';

import { isAllowedExternalUrl, lockDownNavigation } from './hardening.js';

vi.mock('electron', () => ({ app: { on: vi.fn<() => void>() } }));
vi.mock('../logger.js', () => ({ default: { warn: vi.fn<() => void>(), info: vi.fn<() => void>(), error: vi.fn<() => void>() } }));

describe('isAllowedExternalUrl', () => {
  it('allows the licence link, which the GPL obliges us to offer', () => {
    expect(isAllowedExternalUrl('https://github.com/rrdhharun2005-ai/endocare-video-editor/blob/endocare-main/LICENSE')).toBe(true);
  });

  it('refuses the hosts this app used to contact', () => {
    expect(isAllowedExternalUrl('https://losslesscut.mifi.no/config.json')).toBe(false);
    expect(isAllowedExternalUrl('https://losslesscut-analytics.mifi.no/12/abc')).toBe(false);
    expect(isAllowedExternalUrl('https://mifi.no/important')).toBe(false);
    expect(isAllowedExternalUrl('https://losslesscut.app/go/faq')).toBe(false);
    expect(isAllowedExternalUrl('https://a.tile.openstreetmap.org/1/2/3.png')).toBe(false);
  });

  it('refuses anything that is not https, so a link cannot run a program or read a file', () => {
    // eslint-disable-next-line unicorn-js/prefer-https -- the point of the test is that plain http is refused
    expect(isAllowedExternalUrl('http://github.com/')).toBe(false);
    expect(isAllowedExternalUrl('file:///C:/Windows/System32/cmd.exe')).toBe(false);
    // eslint-disable-next-line no-script-url -- the point of the test is that this is refused
    expect(isAllowedExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedExternalUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isAllowedExternalUrl('smb://attacker/share')).toBe(false);
  });

  it('is not fooled by a host that merely contains an allowed one', () => {
    expect(isAllowedExternalUrl('https://github.com.evil.example/')).toBe(false);
    expect(isAllowedExternalUrl('https://notgithub.com/')).toBe(false);
    expect(isAllowedExternalUrl('https://evil.example/?x=github.com')).toBe(false);
  });

  it('is not fooled by credentials in the URL, an old trick for hiding the real host', () => {
    expect(isAllowedExternalUrl('https://github.com@evil.example/')).toBe(false);
  });

  it('refuses nonsense rather than throwing', () => {
    expect(isAllowedExternalUrl('')).toBe(false);
    expect(isAllowedExternalUrl('not a url')).toBe(false);
  });
});

function fakeContents() {
  const handlers = new Map<string, (...args: unknown[]) => void>();
  let windowOpenHandler: ((details: { url: string }) => { action: string }) | undefined;
  return {
    on: (name: string, handler: (...args: unknown[]) => void) => { handlers.set(name, handler); },
    setWindowOpenHandler: (handler: (details: { url: string }) => { action: string }) => { windowOpenHandler = handler; },
    fire: (name: string, ...args: unknown[]) => handlers.get(name)?.(...args),
    openWindow: (url: string) => windowOpenHandler?.({ url }),
    has: (name: string) => handlers.has(name),
  };
}

describe('lockDownNavigation', () => {
  function setup({ isDev = false } = {}) {
    const contents = fakeContents();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    lockDownNavigation(contents as any, { isDev });
    return contents;
  }

  it('lets the app load its own packaged page', () => {
    const contents = setup();
    const event = { preventDefault: vi.fn<() => void>() };
    contents.fire('will-navigate', event, 'file:///C:/app/out/renderer/index.html');
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('blocks navigation to a remote page, which is how a hostile page would reach Node', () => {
    const contents = setup();
    for (const url of ['https://evil.example/', 'http://evil.example/', 'https://losslesscut.app/']) {
      const event = { preventDefault: vi.fn<() => void>() };
      contents.fire('will-navigate', event, url);
      expect(event.preventDefault).toHaveBeenCalled();
    }
  });

  it('blocks the dev server when not running in dev', () => {
    const contents = setup({ isDev: false });
    const event = { preventDefault: vi.fn<() => void>() };
    contents.fire('will-navigate', event, 'http://localhost:3001');
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('allows the dev server only in dev', () => {
    const contents = setup({ isDev: true });
    const event = { preventDefault: vi.fn<() => void>() };
    contents.fire('will-navigate', event, 'http://localhost:3001/index.html');
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('does not treat another localhost port as the dev server', () => {
    const contents = setup({ isDev: true });
    const event = { preventDefault: vi.fn<() => void>() };
    contents.fire('will-navigate', event, 'http://localhost:9999/');
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('denies every request to open a second window', () => {
    const contents = setup();
    expect(contents.openWindow('https://evil.example/')).toStrictEqual({ action: 'deny' });
    expect(contents.openWindow('file:///C:/app/index.html')).toStrictEqual({ action: 'deny' });
  });

  it('refuses to attach a webview', () => {
    const contents = setup();
    const event = { preventDefault: vi.fn<() => void>() };
    contents.fire('will-attach-webview', event);
    expect(event.preventDefault).toHaveBeenCalled();
  });
});
