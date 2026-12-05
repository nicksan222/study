import { vi } from 'vite-plus/test';

import type * as __StudyMockType0 from '#client/lib/host.ts';
import { test } from '#client/test/scenarios.tsx';

function createNative() {
  return {
    enabled: false,
    invoke: vi.fn(),
    openUrl: vi.fn()
  };
}

let native: ReturnType<typeof createNative>;

let browserSignInCallbackUrl: typeof __StudyMockType0.browserSignInCallbackUrl;

let checkDesktopUpdate: typeof __StudyMockType0.checkDesktopUpdate;

let desktopUpdateStatus: typeof __StudyMockType0.desktopUpdateStatus;

let diagnosticLog: typeof __StudyMockType0.diagnosticLog;

let hostCapabilities: typeof __StudyMockType0.hostCapabilities;

let installDesktopUpdate: typeof __StudyMockType0.installDesktopUpdate;

let prepareSignInBrowser: typeof __StudyMockType0.prepareSignInBrowser;

let serverUrl: typeof __StudyMockType0.serverUrl;

let serverOnThisDevice: typeof __StudyMockType0.serverOnThisDevice;

let signInOptions: typeof __StudyMockType0.signInOptions;

test.beforeEach(async ({ moduleMocks }) => {
  native = createNative();
  moduleMocks.use(
    vi.doMock('@tauri-apps/api/core', () => ({
      isTauri: () => native.enabled,
      invoke: native.invoke
    }))
  );
  moduleMocks.use(vi.doMock('@tauri-apps/plugin-opener', () => ({ openUrl: native.openUrl })));
  const __studyMockModule0 = await import('./host');

  browserSignInCallbackUrl = __studyMockModule0.browserSignInCallbackUrl;
  checkDesktopUpdate = __studyMockModule0.checkDesktopUpdate;
  desktopUpdateStatus = __studyMockModule0.desktopUpdateStatus;
  diagnosticLog = __studyMockModule0.diagnosticLog;
  hostCapabilities = __studyMockModule0.hostCapabilities;
  installDesktopUpdate = __studyMockModule0.installDesktopUpdate;
  prepareSignInBrowser = __studyMockModule0.prepareSignInBrowser;
  serverOnThisDevice = __studyMockModule0.serverOnThisDevice;
  serverUrl = __studyMockModule0.serverUrl;
  signInOptions = __studyMockModule0.signInOptions;
});

test.beforeEach(() => {
  native.enabled = false;
  native.invoke.mockReset();
  native.openUrl.mockReset().mockResolvedValue(undefined);
});

test('browser RPC uses its reachable origin and exposes no native capabilities', async ({
  expect
}) => {
  expect(await serverUrl()).toBe(window.location.origin);
  expect(hostCapabilities()).toEqual({ updates: false, diagnostics: false });
  expect(native.invoke).not.toHaveBeenCalled();
});

test('desktop RPC discovers the private server and exposes native capabilities', async ({
  expect
}) => {
  native.enabled = true;
  native.invoke.mockResolvedValue({ baseUrl: 'http://127.0.0.1:43891' });
  expect(await serverUrl()).toBe('http://127.0.0.1:43891');
  expect(native.invoke).toHaveBeenCalledExactlyOnceWith('server_connection');
  expect(hostCapabilities()).toEqual({ updates: true, diagnostics: true });
});

test('the server runs on this device natively or behind a loopback browser origin', ({
  expect
}) => {
  expect(serverOnThisDevice('http://localhost:5173')).toBe(true);
  expect(serverOnThisDevice('http://[::1]:5173')).toBe(true);
  expect(serverOnThisDevice('https://study.example')).toBe(false);
  native.enabled = true;
  expect(serverOnThisDevice('https://study.example')).toBe(true);
});

test('desktop discovery propagates failure rather than using the browser origin', async ({
  expect
}) => {
  native.enabled = true;
  native.invoke.mockRejectedValue(new Error('server unavailable'));
  await expect(serverUrl()).rejects.toThrow('server unavailable');
});

for (const [origin, expected] of [
  ['http://localhost:5173', 'http://127.0.0.1:5173/auth/callback'],
  ['http://127.0.0.1:43891', 'http://127.0.0.1:43891/auth/callback'],
  ['http://[::1]:8080', 'http://127.0.0.1:8080/auth/callback'],
  ['http://localhost', 'http://127.0.0.1/auth/callback']
])
  test(`browser callback preserves the reachable port for ${origin}`, ({ expect }) => {
    expect(browserSignInCallbackUrl(origin!)).toBe(expected);
  });

for (const origin of ['https://host.example', 'http://192.168.1.2:5173', 'https://localhost:5173'])
  test(`unsupported browser origin fails before OAuth: ${origin}`, ({ expect }) => {
    expect(() => browserSignInCallbackUrl(origin)).toThrow(
      expect.objectContaining({ kind: 'unsupported' })
    );
  });

test('only browser sign-in overrides the native callback listener', ({ expect }) => {
  expect(signInOptions()).toEqual({
    callbackUrl: browserSignInCallbackUrl(window.location.origin)
  });
  native.enabled = true;
  expect(signInOptions()).toEqual({});
});

test('browser sign-in reserves a detached popup synchronously before authorization', async ({
  expect
}) => {
  const popup = {
    location: { replace: vi.fn() },
    close: vi.fn(),
    closed: false,
    opener: window
  };
  const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
  const browser = prepareSignInBrowser();

  expect(open).toHaveBeenCalledExactlyOnceWith('about:blank', '_blank');
  expect(popup.opener).toBeNull();
  expect(popup.location.replace).not.toHaveBeenCalled();
  expect(await browser.open('https://auth.example')).toBe(true);
  expect(popup.location.replace).toHaveBeenCalledWith('https://auth.example');
  browser.close();
  expect(popup.close).toHaveBeenCalledOnce();
});

test('blocked or closed sign-in popups report recovery without navigating', async ({ expect }) => {
  const popup = {
    location: { replace: vi.fn() },
    close: vi.fn(),
    closed: true,
    opener: window
  };

  vi.spyOn(window, 'open')
    .mockReturnValueOnce(null)
    .mockReturnValueOnce(popup as unknown as Window);
  const blocked = prepareSignInBrowser();

  expect(await blocked.open('https://auth.example')).toBe(false);
  blocked.close();
  const closed = prepareSignInBrowser();

  expect(await closed.open('https://auth.example')).toBe(false);
  expect(popup.location.replace).not.toHaveBeenCalled();
});

test('desktop sign-in opens the system browser and propagates launch failures', async ({
  expect
}) => {
  native.enabled = true;
  const open = vi.spyOn(window, 'open');
  const browser = prepareSignInBrowser();

  expect(open).not.toHaveBeenCalled();
  expect(await browser.open('https://auth.example')).toBe(true);
  expect(native.openUrl).toHaveBeenCalledExactlyOnceWith('https://auth.example');
  native.openUrl.mockRejectedValueOnce(new Error('No browser'));
  await expect(browser.open('https://auth.example')).rejects.toThrow('No browser');
  browser.close();
});

test('desktop operations preserve native commands and the selected update version', async ({
  expect
}) => {
  native.enabled = true;
  native.invoke
    .mockResolvedValueOnce({ version: '1.0.0', supported: true })
    .mockResolvedValueOnce('1.0.1')
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce('snapshot');
  expect(await desktopUpdateStatus()).toEqual({ version: '1.0.0', supported: true });
  expect(await checkDesktopUpdate()).toBe('1.0.1');
  await installDesktopUpdate('1.0.1');
  expect(await diagnosticLog()).toBe('snapshot');
  expect(native.invoke.mock.calls).toEqual([
    ['desktop_update_status'],
    ['check_for_update'],
    ['install_update', { expectedVersion: '1.0.1' }],
    ['diagnostic_log']
  ]);
});
