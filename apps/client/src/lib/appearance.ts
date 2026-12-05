import { Appearance, defaultAppearancePreferences } from '@study/server/api';
import { createThemeStore, defaultThemeId } from '@study/theme';

import { client } from './api/index.ts';
import { applyThemeToDocument, observeSystemAppearance } from './theme-document';
import { phoneViewportQuery } from './viewport';

let store = createThemeStore({ appearance: 'dark' });

let revision = 0;

let activePage: { document: Document; setZoom: (percent: number) => void } | undefined;

const preferenceProperties = [
  '--appearance-contrast-base',
  '--appearance-contrast-boost',
  '--appearance-contrast-border-boost',
  '--glass-opacity',
  '--ui-animation-duration',
  'zoom'
];

/** Startup preloading is bounded; mounted appearance settings own live reconciliation. */
export async function loadAppearance(signal?: AbortSignal) {
  const [settings, selected, preferences, themes] = await Promise.all([
    client.settings.appSettings({}, { signal }),
    client.themes.selectedTheme({}, { signal }),
    client.settings.appearancePreferences({}, { signal }),
    client.themes.list({ limit: 100 }, { signal })
  ]);

  return { settings, selected, preferences, themes: themes.items };
}

export function applyAppearance({
  settings,
  selected,
  themes,
  preferences = defaultAppearancePreferences
}: Awaited<ReturnType<typeof loadAppearance>>) {
  revision++;
  store.setTheme(themes.find((theme) => theme.id === (selected ?? defaultThemeId)) ?? {});
  store.setAppearance(
    settings.appearance === Appearance.SYSTEM
      ? 'system'
      : settings.appearance === Appearance.LIGHT
        ? 'light'
        : 'dark'
  );
  const element = activePage?.document.documentElement;

  if (element) {
    element.style.setProperty(
      '--appearance-contrast-base',
      `${Math.min(preferences.contrast, 100)}%`
    );
    element.style.setProperty(
      '--appearance-contrast-boost',
      `${Math.max(0, preferences.contrast - 100)}%`
    );
    element.style.setProperty(
      '--appearance-contrast-border-boost',
      `${Math.max(0, preferences.contrast - 100) / 2}%`
    );
    element.style.setProperty('--glass-opacity', `${preferences.glassOpacity}%`);
    element.style.setProperty('--ui-animation-duration', `${preferences.animationDurationMs}ms`);

    activePage?.setZoom(settings.zoomPercent ?? 100);
  }
}

function applyZoom(element: HTMLElement, percent: number): void {
  const zoom = `${percent}%`;
  const previousZoom = element.style.getPropertyValue('zoom') || '100%';

  // A root zoom change invalidates Chromium's in-flight navigation snapshot.
  const transition = element.ownerDocument.activeViewTransition;

  if (previousZoom !== zoom && transition) {
    // skipTransition rejects ready; own only this intentional cancellation.
    void transition.ready.catch((error: unknown) => {
      if (!(error instanceof DOMException) || error.name !== 'AbortError') throw error;
    });
    transition.skipTransition();
  }

  element.style.setProperty('zoom', zoom);
}

export function initializeAppearance(document: Document): () => void {
  let savedZoom = 100;
  const mobile = document.defaultView?.matchMedia(phoneViewportQuery);
  const refreshZoom = () => applyZoom(document.documentElement, mobile?.matches ? 100 : savedZoom);
  const page = {
    document,
    setZoom: (percent: number) => {
      savedZoom = percent;
      refreshZoom();
    }
  };

  activePage = page;
  mobile?.addEventListener('change', refreshZoom);
  const originalPreferences = new Map(
    preferenceProperties.map((key) => [key, document.documentElement.style.getPropertyValue(key)])
  );

  store = createThemeStore({ appearance: 'dark' });
  const restore = applyThemeToDocument(store, document);
  const media = document.defaultView?.matchMedia('(prefers-color-scheme: dark)');
  const stopObserving = media ? observeSystemAppearance(store, media) : () => {};
  const controller = new AbortController();
  const initialRevision = revision;

  void loadAppearance(controller.signal)
    .then((data) => {
      if (!controller.signal.aborted && initialRevision === revision) applyAppearance(data);
    })
    .catch(() => {
      // Startup keeps the default palette when saved appearance is unavailable.
    });

  return () => {
    controller.abort();
    stopObserving();
    mobile?.removeEventListener('change', refreshZoom);
    restore();

    for (const [key, value] of originalPreferences) {
      if (value) document.documentElement.style.setProperty(key, value);
      else document.documentElement.style.removeProperty(key);
    }

    if (activePage === page) activePage = undefined;
  };
}
