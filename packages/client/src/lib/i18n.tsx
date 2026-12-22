import { createLocalization } from '@study/localization';
import type { Locale } from '@study/localization';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
export type { Locale } from '@study/localization';

const LanguageContext = createContext(createLocalization('english'));

const LanguageActionsContext = createContext<{ setLocale: (locale: Locale) => void }>({
  setLocale: () => {}
});

const localeKey = 'study.language';

/**
 * The language this browser last showed, for screens that appear before the server can say
 * which one the reader chose.
 */
export function rememberedLocale(): Locale | undefined {
  try {
    const locale = localStorage.getItem(localeKey);

    return locale === 'english' || locale === 'italian' ? locale : undefined;
  } catch {
    return undefined;
  }
}

function rememberLocale(locale: Locale) {
  try {
    localStorage.setItem(localeKey, locale);
  } catch {
    // The next visit then starts in the default language until the server answers.
  }
}

export function LanguageProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [savedLocale, setSavedLocale] = useState<Locale>();
  const selected = savedLocale ?? locale;
  const localization = useMemo(() => createLocalization(selected), [selected]);
  const actions = useMemo(
    () => ({
      setLocale: (next: Locale) => {
        setSavedLocale(next);
        rememberLocale(next);
      }
    }),
    []
  );

  useEffect(() => {
    document.documentElement.lang = selected === 'italian' ? 'it' : 'en';
  }, [selected]);

  return (
    <LanguageActionsContext.Provider value={actions}>
      <LanguageContext.Provider value={localization}>{children}</LanguageContext.Provider>
    </LanguageActionsContext.Provider>
  );
}

export function useI18n() {
  return useContext(LanguageContext);
}

export function useLanguage() {
  return useContext(LanguageActionsContext);
}
