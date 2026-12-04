import { client } from '#client/lib/api/index.ts';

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
