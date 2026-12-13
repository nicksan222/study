import { StudyError } from '@study/server/api';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';

/** The desktop host owns a private server on a random port; browsers reach it through their origin. */
export async function serverUrl(): Promise<string> {
  if (!isTauri()) return window.location.origin;

  const connection = await invoke<{ baseUrl: string }>('server_connection');

  return connection.baseUrl;
}

export type SignInBrowser = {
  open: (url: string) => Promise<boolean>;
  close: () => void;
};

/** Reserve web popups during the user gesture; native hosts use the system browser. */
export function prepareSignInBrowser(): SignInBrowser {
  if (isTauri())
    return {
      open: async (url) => {
        await openUrl(url);

        return true;
      },
      close: () => {}
    };

  const popup = window.open('about:blank', '_blank');

  if (popup) popup.opener = null;

  return {
    open: async (url) => {
      if (!popup || popup.closed) return false;

      popup.location.replace(url);

      return true;
    },
    close: () => popup?.close()
  };
}

/**
 * What this runtime can do. Native capabilities need Tauri. The in-browser server worker
 * lacks the HTTP server that receives a provider's sign-in redirect, and the file system and
 * processes that speech models and backups need, and the HTML, Office and spreadsheet
 * decoders. Its library lives in browser storage, so the person chooses where it lives on
 * first run.
 */
export function hostCapabilities() {
  const native = isTauri();
  const server = import.meta.env.MODE !== 'worker';

  return {
    updates: native,
    diagnostics: native,
    accountSignIn: server,
    speech: server,
    backups: server,
    documentImports: server,
    storageChoice: !server
  };
}

/** Asks the browser not to evict the library under storage pressure; a refusal changes nothing. */
export function requestPersistentStorage(): void {
  void navigator.storage?.persist?.().catch(() => {});
}

const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The desktop host runs its private server; a browser reaches it on this device only over loopback. */
export function serverOnThisDevice(origin = window.location.origin): boolean {
  return isTauri() || loopbackHosts.has(new URL(origin).hostname);
}

/** Custom-scheme origins need a hierarchical base for internal router rewrites. */
export function routerOrigin(): string | undefined {
  return typeof window !== 'undefined' &&
    (window.origin === 'tauri://localhost' || window.location.protocol === 'tauri:')
    ? 'http://localhost'
    : undefined;
}

/** Use the browser's reachable forwarded port, independent of the server's private listener. */
export function browserSignInCallbackUrl(origin: string): string {
  const url = new URL(origin);

  if (url.protocol !== 'http:' || !loopbackHosts.has(url.hostname))
    throw new StudyError(
      'unsupported',
      'ChatGPT sign-in requires Study on an HTTP loopback origin'
    );

  url.hostname = '127.0.0.1';

  return new URL('/auth/callback', url).href;
}

export function signInOptions(): { callbackUrl?: string } {
  return isTauri() ? {} : { callbackUrl: browserSignInCallbackUrl(window.location.origin) };
}

export const desktopUpdateStatus = () =>
  invoke<{ version: string; supported: boolean }>('desktop_update_status');

export const checkDesktopUpdate = () => invoke<string | null>('check_for_update');

export const setDesktopUpdateMenu = (menuLabel: string, itemLabel: string) =>
  invoke<void>('set_desktop_update_menu', { menuLabel, itemLabel });

export const listenForDesktopUpdateCheck = (check: () => void) =>
  listen('desktop-update-check', check);

export const installDesktopUpdate = (expectedVersion: string) =>
  invoke<void>('install_update', { expectedVersion });

export const diagnosticLog = () => invoke<string>('diagnostic_log');

export function reportServerConnected() {
  if (isTauri()) void invoke('report_server_connected').catch(() => {});
}

export { microphoneAvailable, captureMicrophone } from './microphone/microphone.ts';
export type { MicrophoneCapture } from './microphone/microphone.ts';
