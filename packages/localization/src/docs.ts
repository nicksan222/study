// The guide's own words, outside the pages' Markdown: its title, the sections of its sidebar,
// the legal pages' operator block and the reading interface Fumadocs draws around a page.
// `interface` is keyed by Fumadocs' message keys, so a new key it adds shows in English until
// it is written here.

const english = {
  title: 'Study docs',
  description:
    'Write notes, upload files in Materials, then generate study notes or practice from the sources you choose. Follow the workflow or jump to the guide you need.',
  home: 'Study',
  sections: {
    start: 'Get started',
    capture: 'Capture material',
    pages: 'Study notes',
    practice: 'Practice',
    reference: 'Reference',
    legal: 'Legal'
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
  interface: {
    displayName: 'English',
    'Back to Home(404 not found page)': 'Back to the guide',
    'Choose a language(language switcher)': 'Choose a language',
    'Close Banner(banner)(aria-label)': 'Close banner',
    'Close Search(search dialog)(aria-label)': 'Close search',
    'Close Sidebar(aria-label)': 'Close sidebar',
    'Close Sidebar(sidebar)(aria-label)': 'Close sidebar',
    'Close(image zoom)(aria-label)': 'Close',
    'Collapse Sidebar(sidebar)(aria-label)': 'Collapse sidebar',
    'Copied Anchor Link(heading anchor)(aria-label)': 'Link copied',
    'Copied Link(accordion)(aria-label)': 'Link copied',
    'Copied Text(code block)(aria-label)': 'Copied',
    'Copy Anchor Link(heading anchor)(aria-label)': 'Copy link to this section',
    'Copy Link(accordion)(aria-label)': 'Copy link',
    'Copy Text(code block)(aria-label)': 'Copy',
    'Dark(theme switcher)(aria-label)': 'Dark',
    'Edit on GitHub(edit page)': 'Edit this page',
    'Hide Sidebar(sidebar)': 'Hide sidebar',
    'Image Thumbnails(image zoom)(aria-label)': 'Image thumbnails',
    'Image Viewer(image zoom)(aria-label)': 'Image viewer',
    'Images(image zoom)(aria-label)': 'Images',
    'Language(language switcher)': 'Language',
    'Last updated on(page footer)': 'Last updated on',
    'Light(theme switcher)(aria-label)': 'Light',
    'Next Page(pagination)': 'Next',
    'No Headings(table of contents)': 'No headings',
    'No results found(search dialog)': 'No results found',
    'On this page(table of contents)': 'On this page',
    'Open Search(search trigger)(aria-label)': 'Open search',
    'Open Sidebar(aria-label)': 'Open sidebar',
    'Open Sidebar(sidebar)(aria-label)': 'Open sidebar',
    'Options(aria-label)': 'Options',
    'Page Not Found(404 not found page)': 'Page not found',
    'Previous Page(pagination)': 'Previous',
    'Search failed(search dialog)': 'Search failed',
    'Search failed, showing results for {query}(search dialog)':
      'Search failed, showing results for {query}',
    'Search(search dialog)': 'Search the guide',
    'Search(search trigger)': 'Search',
    'Show Sidebar(sidebar)': 'Show sidebar',
    'Skip to Content(skip link)': 'Skip to content',
    'System(theme switcher)(aria-label)': 'System',
    'Table of Contents(inline table of contents)': 'Contents',
    'The page you are looking for might have been removed, had its name changed, or is temporarily unavailable.(404 not found page)':
      'This page was moved or removed. Search the guide or start from its first page.',
    'Theme(site menu)': 'Theme',
    'Toggle Menu(home layout header)(aria-label)': 'Menu',
    'Toggle Theme(theme switcher)(aria-label)': 'Change theme',
    'Zoom In(image zoom)(aria-label)': 'Zoom in',
    'Zoom Out(image zoom)(aria-label)': 'Zoom out',
    'carousel(image zoom)(aria-roledescription)': 'carousel',
    'slide(image zoom)(aria-roledescription)': 'slide',
    '{index} of {total}(image zoom)': '{index} of {total}'
  }
} as const;

type Widen<T> = T extends string
  ? string
  : T extends readonly (infer Item)[]
    ? readonly Widen<Item>[]
    : { [Key in keyof T]: Widen<T[Key]> };

const italian: Widen<typeof english> = {
  title: 'Guida di Study',
  description:
    'Scrivi note, carica i file in Materiali e genera appunti di studio o esercitazioni dalle fonti che scegli. Segui il percorso o apri la guida che ti serve.',
  home: 'Study',
  sections: {
    start: 'Per iniziare',
    capture: 'Raccogliere il materiale',
    pages: 'Appunti di studio',
    practice: 'Esercitarsi',
    reference: 'Consultazione',
    legal: 'Note legali'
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
  interface: {
    displayName: 'Italiano',
    'Back to Home(404 not found page)': 'Torna alla guida',
    'Choose a language(language switcher)': 'Scegli una lingua',
    'Close Banner(banner)(aria-label)': 'Chiudi l’avviso',
    'Close Search(search dialog)(aria-label)': 'Chiudi la ricerca',
    'Close Sidebar(aria-label)': 'Chiudi la barra laterale',
    'Close Sidebar(sidebar)(aria-label)': 'Chiudi la barra laterale',
    'Close(image zoom)(aria-label)': 'Chiudi',
    'Collapse Sidebar(sidebar)(aria-label)': 'Comprimi la barra laterale',
    'Copied Anchor Link(heading anchor)(aria-label)': 'Link copiato',
    'Copied Link(accordion)(aria-label)': 'Link copiato',
    'Copied Text(code block)(aria-label)': 'Copiato',
    'Copy Anchor Link(heading anchor)(aria-label)': 'Copia il link a questa sezione',
    'Copy Link(accordion)(aria-label)': 'Copia il link',
    'Copy Text(code block)(aria-label)': 'Copia',
    'Dark(theme switcher)(aria-label)': 'Scuro',
    'Edit on GitHub(edit page)': 'Modifica questa pagina',
    'Hide Sidebar(sidebar)': 'Nascondi la barra laterale',
    'Image Thumbnails(image zoom)(aria-label)': 'Miniature',
    'Image Viewer(image zoom)(aria-label)': 'Visualizzatore di immagini',
    'Images(image zoom)(aria-label)': 'Immagini',
    'Language(language switcher)': 'Lingua',
    'Last updated on(page footer)': 'Ultimo aggiornamento il',
    'Light(theme switcher)(aria-label)': 'Chiaro',
    'Next Page(pagination)': 'Successiva',
    'No Headings(table of contents)': 'Nessun titolo',
    'No results found(search dialog)': 'Nessun risultato',
    'On this page(table of contents)': 'In questa pagina',
    'Open Search(search trigger)(aria-label)': 'Apri la ricerca',
    'Open Sidebar(aria-label)': 'Apri la barra laterale',
    'Open Sidebar(sidebar)(aria-label)': 'Apri la barra laterale',
    'Options(aria-label)': 'Opzioni',
    'Page Not Found(404 not found page)': 'Pagina non trovata',
    'Previous Page(pagination)': 'Precedente',
    'Search failed(search dialog)': 'Ricerca non riuscita',
    'Search failed, showing results for {query}(search dialog)':
      'Ricerca non riuscita, risultati per {query}',
    'Search(search dialog)': 'Cerca nella guida',
    'Search(search trigger)': 'Cerca',
    'Show Sidebar(sidebar)': 'Mostra la barra laterale',
    'Skip to Content(skip link)': 'Vai al contenuto',
    'System(theme switcher)(aria-label)': 'Sistema',
    'Table of Contents(inline table of contents)': 'Indice',
    'The page you are looking for might have been removed, had its name changed, or is temporarily unavailable.(404 not found page)':
      'Questa pagina è stata spostata o rimossa. Cerca nella guida o riparti dalla prima pagina.',
    'Theme(site menu)': 'Tema',
    'Toggle Menu(home layout header)(aria-label)': 'Menu',
    'Toggle Theme(theme switcher)(aria-label)': 'Cambia tema',
    'Zoom In(image zoom)(aria-label)': 'Ingrandisci',
    'Zoom Out(image zoom)(aria-label)': 'Riduci',
    'carousel(image zoom)(aria-roledescription)': 'carosello',
    'slide(image zoom)(aria-roledescription)': 'immagine',
    '{index} of {total}(image zoom)': '{index} di {total}'
  }
};

export const docsCopy = { en: english, it: italian };
