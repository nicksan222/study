import { docsCopy } from '@study/localization';
import { defineI18n } from 'fumadocs-core/i18n';
import { defineI18nUI } from 'fumadocs-ui/i18n';

export type Language = keyof typeof docsCopy;

// English pages sit at `/docs`, Italian ones at `/it/docs`, the paths the website links to.
export const i18n = defineI18n({
  languages: ['en', 'it'],
  defaultLanguage: 'en',
  hideLocale: 'default-locale',
  parser: 'dir'
});

export const interfaceCopy = defineI18nUI(i18n, {
  en: docsCopy.en.interface,
  it: docsCopy.it.interface
});
