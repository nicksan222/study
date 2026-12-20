// Consent banner and privacy settings copy for the landing site, the docs and the web app.
// The shape follows the c15t message catalog; only the categories Study uses are listed.

const english = {
  privacySettings: 'Privacy settings',
  messages: {
    common: {
      acceptAll: 'Allow statistics',
      rejectAll: 'Only necessary',
      customize: 'Choose',
      save: 'Save choices',
      close: 'Close',
      dismiss: 'Dismiss',
      acknowledge: 'OK',
      securedBy: 'Secured by'
    },
    legalLinks: {
      privacyPolicy: 'Privacy policy',
      cookiePolicy: 'Cookie policy',
      termsOfService: 'Terms of use'
    },
    rights: {
      optOut: 'Do not sell or share my data',
      preferences: 'Manage preferences'
    },
    cookieBanner: {
      title: 'Your privacy',
      description:
        'Study counts anonymous visits only if you allow it. Nothing is measured until you choose, and you can change your mind from Privacy settings at any time.',
      noticeTitle: 'Privacy notice',
      noticeDescription:
        'Study counts anonymous visits only if you allow it. You can change your choice from Privacy settings at any time.'
    },
    consentManagerDialog: {
      title: 'Privacy settings',
      description:
        'Choose what this site may measure. Your choice is stored in this browser only and applies until you change it.'
    },
    consentTypes: {
      necessary: {
        title: 'Necessary',
        description:
          'Remembers your privacy choice in this browser. It is always on and is never shared.'
      },
      measurement: {
        title: 'Visit statistics',
        description:
          'Anonymous, aggregated page views and loading times through Vercel Web Analytics and Speed Insights, with no cookies and no cross-site tracking.'
      }
    }
  }
};

const italian: typeof english = {
  privacySettings: 'Impostazioni privacy',
  messages: {
    common: {
      acceptAll: 'Consenti statistiche',
      rejectAll: 'Solo necessari',
      customize: 'Scegli',
      save: 'Salva le scelte',
      close: 'Chiudi',
      dismiss: 'Ignora',
      acknowledge: 'OK',
      securedBy: 'Protetto da'
    },
    legalLinks: {
      privacyPolicy: 'Informativa sulla privacy',
      cookiePolicy: 'Cookie policy',
      termsOfService: "Condizioni d'uso"
    },
    rights: {
      optOut: 'Non vendere né condividere i miei dati',
      preferences: 'Gestisci preferenze'
    },
    cookieBanner: {
      title: 'La tua privacy',
      description:
        'Study conta le visite in forma anonima solo se lo consenti. Nulla viene misurato finché non scegli, e puoi cambiare idea in qualsiasi momento da Impostazioni privacy.',
      noticeTitle: 'Informativa privacy',
      noticeDescription:
        'Study conta le visite in forma anonima solo se lo consenti. Puoi cambiare la tua scelta in qualsiasi momento da Impostazioni privacy.'
    },
    consentManagerDialog: {
      title: 'Impostazioni privacy',
      description:
        'Scegli cosa può misurare questo sito. La scelta resta solo in questo browser e vale finché non la cambi.'
    },
    consentTypes: {
      necessary: {
        title: 'Necessari',
        description:
          'Ricordano la tua scelta sulla privacy in questo browser. Sono sempre attivi e non vengono mai condivisi.'
      },
      measurement: {
        title: 'Statistiche delle visite',
        description:
          'Visualizzazioni di pagina e tempi di caricamento anonimi e aggregati tramite Vercel Web Analytics e Speed Insights, senza cookie e senza tracciamento tra siti.'
      }
    }
  }
};

export const consentCopy = { en: english, it: italian };
