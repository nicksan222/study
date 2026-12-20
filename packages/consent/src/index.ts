//! Consent for the visit statistics Study's Vercel deployment measures. The website, the docs
//! and the web app start the same banner, so one choice in a browser covers all three.

import { init, local } from '@c15t/browser';
import { vercelAnalytics } from '@c15t/integrations/vercel-analytics';
import { vercelSpeedInsights } from '@c15t/integrations/vercel-speed-insights';
import { consentCopy } from '@study/localization';

export type ConsentLanguage = keyof typeof consentCopy;

/** A link to this address opens the privacy settings once the banner has started. */
export const privacySettingsHref = '#c15t-preferences';

interface ConsentOptions {
  language: ConsentLanguage;
  /** Rewrites each reported address, for pages whose paths carry private ids. */
  page?: (href: string) => string;
  /** Shows a small button that reopens the settings, for pages with no link to them. */
  trigger?: boolean;
}

// Study's own tokens, which reach c15t's shadow root because custom properties inherit, so
// the banner follows the page's light or dark theme.
const colors = {
  primary: 'var(--primary)',
  primaryHover: 'var(--primary)',
  surface: 'var(--popover)',
  surfaceHover: 'var(--accent)',
  border: 'var(--border)',
  borderHover: 'var(--input)',
  text: 'var(--foreground)',
  textMuted: 'var(--text-muted)',
  textOnPrimary: 'var(--primary-foreground)',
  switchTrack: 'var(--input)',
  switchTrackActive: 'var(--primary)',
  switchThumb: 'var(--background)'
};

/**
 * Shows the consent banner and loads Vercel Web Analytics and Speed Insights from the site's
 * own origin only while the visitor allows visit statistics. The choice stays in this browser:
 * c15t runs in local mode and records nothing on a server.
 */
export function startConsent({ language, page = (href) => href, trigger = false }: ConsentOptions) {
  const docs = language === 'it' ? '/it/docs' : '/docs';

  // The tracker replays this queue when it loads, so every page view passes through `page`.
  window.vaq = window.vaq ?? [];
  window.vaq.push(['beforeSend', (event: { url: string }) => ({ ...event, url: page(event.url) })]);

  return init({
    mode: local({ acknowledgeNoRecords: true }),
    consentCategories: ['necessary', 'measurement'],
    scripts: [
      vercelAnalytics({ mode: 'production', scriptUrl: '/_vercel/insights/script.js' }),
      vercelSpeedInsights({
        scriptUrl: '/_vercel/speed-insights/script.js',
        beforeSend: (event) => {
          const url = page(event.url);

          return { ...event, url, route: new URL(url).pathname };
        }
      })
    ],
    overrides: { language },
    i18n: {
      locale: language,
      messages: { en: consentCopy.en.messages, it: consentCopy.it.messages }
    },
    legalLinks: {
      privacyPolicy: { href: `${docs}/privacy-policy/` },
      termsOfService: { href: `${docs}/terms/` }
    },
    reloadOnConsentRevoked: true,
    ui: {
      colorScheme: null,
      theme: {
        colors,
        dark: colors,
        typography: { fontFamily: 'inherit' }
      },
      trigger: trigger && {
        size: 'sm',
        position: 'bottom-left',
        showWhen: 'after-consent',
        ariaLabel: consentCopy[language].privacySettings
      }
    }
  });
}
