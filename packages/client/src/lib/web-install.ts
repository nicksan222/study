import { useSyncExternalStore } from 'react';

/** Chromium's offer to install the page, missing from TypeScript's DOM library. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * How this browser can install the web app: by asking the person, or from a Safari menu they open
 * themselves. `unavailable` covers other browsers and apps whose server runs outside the page.
 */
export type WebInstall = 'prompt' | 'home-screen' | 'dock' | 'installed' | 'unavailable';

/** Whether the person can install the app from here now. */
export function isInstallable(install: WebInstall): boolean {
  return install !== 'installed' && install !== 'unavailable';
}

let current: WebInstall = 'unavailable';

let offer: InstallPromptEvent | undefined;

const listeners = new Set<() => void>();

function update(next: WebInstall) {
  current = next;
  listeners.forEach((listener) => listener());
}

/** The Safari menu that installs a page. Other iOS browsers share Safari's; web views have none. */
function safariMenu({ userAgent, maxTouchPoints }: Navigator): WebInstall {
  if (!userAgent.includes('Safari/')) return 'unavailable';

  // iPadOS introduces itself as a Mac with a touchscreen.
  if (/iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes('Macintosh') && maxTouchPoints > 1))
    return 'home-screen';

  const [, version] = /Macintosh.* Version\/(\d+)\S* Safari\//.exec(userAgent) ?? [];

  // macOS Safari adds pages to the Dock from version 17.
  return Number(version) >= 17 ? 'dock' : 'unavailable';
}

/** Browsers grant this to an installed app without asking, so its data is not evicted. */
function keepStorage() {
  void navigator.storage?.persist?.().catch(() => {});
}

/**
 * Follow whether the web app can be or is installed. Start before rendering: the browser makes
 * its offer once, as the page loads. The returned function stops watching.
 */
export function watchWebInstall(): () => void {
  const watching = new AbortController();

  const installed = () => {
    offer = undefined;
    keepStorage();
    update('installed');
  };

  window.addEventListener(
    'beforeinstallprompt',
    (event) => {
      event.preventDefault();
      offer = event as InstallPromptEvent;
      update('prompt');
    },
    { signal: watching.signal }
  );
  window.addEventListener('appinstalled', installed, { signal: watching.signal });

  if (window.matchMedia('(display-mode: standalone)').matches) installed();
  else update(safariMenu(navigator));

  return () => {
    watching.abort();
    offer = undefined;
    update('unavailable');
  };
}

/** Show the browser's install dialog. An offer works once; the browser may make another. */
export async function promptWebInstall(): Promise<void> {
  const accepted = offer;

  if (!accepted) return;

  offer = undefined;
  await accepted.prompt();

  // Installing or a new offer may have moved on while the dialog was open.
  if (!offer && current === 'prompt') update('unavailable');
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => void listeners.delete(listener);
}

export function useWebInstall(): WebInstall {
  return useSyncExternalStore(subscribe, () => current);
}
