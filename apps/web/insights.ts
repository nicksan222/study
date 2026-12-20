import { startConsent } from '@study/consent';

import { anonymize } from './anonymize.ts';

// The app has no page of its own for the choice, so a small button reopens the settings.
startConsent({
  language: navigator.language.toLowerCase().startsWith('it') ? 'it' : 'en',
  page: anonymize,
  trigger: true
});
