import { createLocalization } from '@study/localization';
import type { Locale } from '@study/localization';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
export type { Locale } from '@study/localization';

const LanguageContext = createContext(createLocalization('english'));

const LanguageActionsContext = createContext<{ setLocale: (locale: Locale) => void }>({
  setLocale: () => {}
});

/** Where this device remembers the saved language for screens shown before the database opens. */
type LocaleHint = Pick<Storage, 'getItem' | 'setItem'>;

const hintKey = 'study.locale';

/**
 * The language before the saved setting is readable: the one last saved on this device, else
 * the first browser language Study speaks, else English.
 */
export function startingLocale(hint: LocaleHint | undefined, languages: readonly string[]): Locale {
  const remembered = hint?.getItem(hintKey);

  if (remembered === 'english' || remembered === 'italian') return remembered;

  const spoken = languages
    .map((tag) => tag.split('-')[0]?.toLowerCase())
    .find((language) => language === 'en' || language === 'it');

  return spoken === 'it' ? 'italian' : 'english';
}

/** With a `hint`, the saved language is remembered there; the database stays its source of truth. */
export function LanguageProvider({
  locale,
  hint,
  children
}: {
  locale: Locale;
  hint?: LocaleHint;
  children: ReactNode;
}) {
  const [savedLocale, setLocale] = useState<Locale>();
  const selected = savedLocale ?? locale;
  const localization = useMemo(() => createLocalization(selected), [selected]);
  const actions = useMemo(() => ({ setLocale }), []);

  useEffect(() => {
    document.documentElement.lang = selected === 'italian' ? 'it' : 'en';
  }, [selected]);

  useEffect(() => {
    if (savedLocale) hint?.setItem(hintKey, savedLocale);
  }, [hint, savedLocale]);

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
