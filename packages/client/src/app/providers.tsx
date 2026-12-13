import { Language } from '@study/server/api';
import { ToastProvider, TooltipProvider } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { ReactNode } from 'react';

import { AssistantProvider } from '#client/features/assistant/index.ts';
import { ApiProvider, currentTransport } from '#client/lib/api/index.ts';
import type { ServerLink } from '#client/lib/api/index.ts';
import { appSettingsQueryOptions } from '#client/lib/app-settings.queries.ts';

import type { Locale, LocaleHint } from '../lib/i18n';
import { LanguageProvider, useLanguage, useI18n } from '../lib/i18n';
import { BackupNotifications } from '../pages/settings/data/notifications';
import { ModelUpdateNotifications } from './model-update-notifications';
import { OnboardingProvider } from './onboarding';

export function Providers({
  children,
  transport,
  locale = 'english',
  localeHint,
  reload,
  renderApp = (content) => content
}: {
  children: ReactNode;
  /** Routes every call through this link instead of the Study server. */
  transport?: ServerLink;
  locale?: Locale;
  /** Remembers the saved language for screens shown before the database is readable. */
  localeHint?: LocaleHint;
  /** Starts the app again, as on a library staged to replace this one. */
  reload?: () => Promise<void>;
  renderApp?: (content: ReactNode) => ReactNode;
}) {
  return (
    <ApiProvider transport={transport}>
      <TooltipProvider>
        <LanguageProvider locale={locale} hint={localeHint}>
          <Notifications>
            {renderApp(
              <>
                <SavedLanguage />
                <BackupNotifications />
                <ModelUpdateNotifications transport={transport ?? currentTransport()} />
                <AssistantProvider>
                  <OnboardingProvider reload={reload}>{children}</OnboardingProvider>
                </AssistantProvider>
              </>
            )}
          </Notifications>
        </LanguageProvider>
      </TooltipProvider>
    </ApiProvider>
  );
}

function SavedLanguage() {
  const { data } = useQuery(appSettingsQueryOptions());
  const { setLocale } = useLanguage();

  useEffect(() => {
    if (data) setLocale(data.language === Language.ITALIAN ? 'italian' : 'english');
  }, [data, setLocale]);

  return null;
}

function Notifications({ children }: { children: ReactNode }) {
  const { t } = useI18n();

  return (
    <ToastProvider closeLabel={t('Close')} viewportLabel={t('NotificationsLabel')}>
      {children}
    </ToastProvider>
  );
}
