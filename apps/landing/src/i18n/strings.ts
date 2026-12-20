// Every word the site's pages show, outside the docs' own Markdown, in English and Italian.
// The two must say the same thing; the Italian is written, not translated word for word.
// The landing's sections take their copy from `landingCopy`, spread in here so `t(lang)` stays
// the one way in.

import { landingCopy } from '@study/localization';

export type Lang = 'en' | 'it';

export const repo = 'https://github.com/nicksan222/study';

export const releases = `${repo}/releases`;

const latest = `${releases}/latest/download`;

/** What the release publishes, one row per installer (tooling/scripts/release/release.sh enforces these stable names). */
export const platforms = [
  { os: 'mac', file: 'study-macos-aarch64.dmg' },
  { os: 'windows', file: 'study-windows-x86_64.exe' },
  { os: 'linux', file: 'study-linux-x86_64.AppImage' },
  { os: 'linux-arm', file: 'study-linux-aarch64.AppImage' }
] as const;

type Os = (typeof platforms)[number]['os'];

export const downloadUrl = (file: string) => `${latest}/${file}`;

/** The web app, which the Landing workflow publishes beside the site. */
export const webApp = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/app/`;

/** A path inside the site, with the base and the language prefix. */
export function href(lang: Lang, path = ''): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const prefix = lang === 'en' ? '' : `/${lang}`;
  const clean = path.replace(/^\//, '');

  return `${base}${prefix}/${clean}`;
}

const en = {
  otherLang: 'Italiano',
  skip: 'Skip to content',
  nav: { docs: 'Docs', github: 'GitHub', download: 'Download' },
  meta: {
    title: 'Study: a calm place for everything you learn',
    description:
      'Bring your lectures, slides and PDFs. Study reads them, answers your questions with citations, and turns them into flashcards and practice.'
  },
  ...landingCopy.en,
  get: {
    rows: {
      mac: { name: 'macOS on Apple Silicon', label: 'Download for macOS on Apple Silicon' },
      windows: { name: 'Windows', label: 'Download for Windows, x86-64' },
      linux: { name: 'Linux x86-64', label: 'Download the Linux x86-64 AppImage' },
      'linux-arm': { name: 'Linux ARM64', label: 'Download the Linux ARM64 AppImage' }
    } satisfies Record<Os, { name: string; label: string }>,
    linuxNote: 'Linux needs Ubuntu 24.04, Debian 13 or newer.',
    early: 'Study is in early development. Expect rough edges, and',
    tellUs: 'tell us about them',
    install: 'Installing Study',
    all: 'All releases',
    browser: 'Open Study in your browser'
  },
  footer: {
    license: 'Apache 2.0 or MIT',
    contribute: 'Contribute',
    bug: 'Report a bug',
    privacy: 'Privacy',
    terms: 'Terms'
  },
  legal: {
    vat: 'VAT',
    contact: 'Privacy requests:',
    contactFallback: [
      'For questions about this page,',
      'open an issue on GitHub',
      '. Issues are public, so leave personal details out.'
    ],
    updated: 'Last updated'
  },
  docs: {
    title: 'Docs',
    lead: landingCopy.en.docsNavigation.lead,
    sections: landingCopy.en.docsNavigation.sections,
    sectionDescriptions: landingCopy.en.docsNavigation.descriptions,
    menu: 'Docs menu',
    next: 'Next',
    turn: 'Previous and next page',
    previous: 'Previous',
    edit: 'Edit this page'
  }
} as const;

type Shape<T> = T extends string
  ? string
  : T extends readonly (infer Item)[]
    ? readonly Shape<Item>[]
    : { [K in keyof T]: Shape<T[K]> };

const it: Shape<typeof en> = {
  otherLang: 'English',
  skip: 'Vai al contenuto',
  nav: { docs: 'Guida', github: 'GitHub', download: 'Scarica' },
  meta: {
    title: 'Study: un posto tranquillo per tutto ciò che impari',
    description:
      'Porta lezioni, slide e PDF. Study li legge, risponde alle tue domande citando le fonti e li trasforma in flashcard ed esercizi.'
  },
  ...landingCopy.it,
  get: {
    rows: {
      mac: { name: 'macOS su Apple Silicon', label: 'Scarica per macOS su Apple Silicon' },
      windows: { name: 'Windows', label: 'Scarica per Windows, x86-64' },
      linux: { name: 'Linux x86-64', label: 'Scarica l’AppImage Linux x86-64' },
      'linux-arm': { name: 'Linux ARM64', label: 'Scarica l’AppImage Linux ARM64' }
    },
    linuxNote: 'Su Linux serve Ubuntu 24.04, Debian 13 o successivi.',
    early: 'Study è nelle prime fasi di sviluppo. Aspettati qualche imperfezione, e',
    tellUs: 'segnalacela',
    install: 'Installare Study',
    all: 'Tutte le versioni',
    browser: 'Apri Study nel browser'
  },
  footer: {
    license: 'Apache 2.0 o MIT',
    contribute: 'Contribuisci',
    bug: 'Segnala un problema',
    privacy: 'Privacy',
    terms: 'Condizioni'
  },
  legal: {
    vat: 'P. IVA',
    contact: 'Richieste sulla privacy:',
    contactFallback: [
      'Per domande su questa pagina,',
      'apri una segnalazione su GitHub',
      '. Le segnalazioni sono pubbliche: non inserire dati personali.'
    ],
    updated: 'Ultimo aggiornamento'
  },
  docs: {
    title: 'Guida',
    lead: landingCopy.it.docsNavigation.lead,
    sections: landingCopy.it.docsNavigation.sections,
    sectionDescriptions: landingCopy.it.docsNavigation.descriptions,
    menu: 'Menu della guida',
    next: 'Successiva',
    turn: 'Pagina precedente e successiva',
    previous: 'Precedente',
    edit: 'Modifica questa pagina'
  }
};

const strings = { en, it };

export const t = (lang: Lang) => strings[lang];
