import { StudyError } from '@study/server/api';
import type { StartSignInInput } from '@study/server/api';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';

import { backendSignInReturn } from './api/backend.ts';
import { listenForSignInCallback, signInCallbackPath } from './sign-in-callback.ts';

export type SignInBrowser = {
  open: (url: string) => Promise<boolean>;
  close: () => void;
};

/**
 * Reserve web popups during the user gesture; native hosts use the system browser. Until it is
 * closed, `receive` gets the redirects that land on the app's own callback page.
 */
export function prepareSignInBrowser(receive?: (query: string) => Promise<boolean>): SignInBrowser {
  if (isTauri())
    return {
      open: async (url) => {
        await openUrl(url);

        return true;
      },
      close: () => {}
    };

  const stopListening =
    receive && backendSignInReturn() === 'page' ? listenForSignInCallback(receive) : undefined;
  const popup = window.open('about:blank', '_blank');

  if (popup) popup.opener = null;

  return {
    open: async (url) => {
      if (!popup || popup.closed) return false;

      popup.location.replace(url);

      return true;
    },
    close: () => {
      stopListening?.();
      popup?.close();
    }
  };
}

/** Existing native capabilities; browser development uses the same RPC application. */
export function hostCapabilities() {
  const native = isTauri();

  return { updates: native, diagnostics: native };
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
      'Account sign-in requires Study on an HTTP loopback origin'
    );

  url.hostname = '127.0.0.1';

  return new URL('/auth/callback', url).href;
}

/** The account sign-ins a person can start. */
export type SignInProvider = NonNullable<StartSignInInput['provider']>;

/** OpenAI returns ChatGPT sign-in only to loopback, where a page cannot listen. */
export function signInNeedsDesktop(provider: SignInProvider): boolean {
  return provider === 'chatgpt' && !isTauri() && backendSignInReturn() === 'page';
}

/** Where `provider` returns to, unless the desktop's server chooses a listener of its own. */
export function signInOptions(
  provider: SignInProvider,
  origin = window.location.origin
): { callbackUrl?: string } {
  if (isTauri()) return {};

  if (backendSignInReturn() === 'server') return { callbackUrl: browserSignInCallbackUrl(origin) };

  if (signInNeedsDesktop(provider))
    throw new StudyError('unsupported', 'This account signs in only from the desktop app');

  const base = new URL(import.meta.env.BASE_URL, origin);

  return { callbackUrl: new URL(signInCallbackPath, base).href };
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

/** An absolute in-app URL for a router location, suitable for copying. */
export function appUrl(href: string): string {
  return new URL(href, window.location.origin).toString();
}
