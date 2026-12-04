import { Language } from '@study/contracts';
import { ToastProvider, TooltipProvider } from '@study/ui';
import { useEffect } from 'react';
import type { ReactNode } from 'react';

import { AssistantProvider } from '#client/features/assistant/index.ts';

import { createRpcTransport } from '#client/lib/api/client.ts';
import type { RpcTransport } from '#client/lib/api/client.ts';
import { configureRpcTransport, RpcProvider, rpc } from '#client/lib/api/rpc.ts';
import type { Locale } from '../lib/i18n';
import { LanguageProvider, useLanguage, useI18n } from '../lib/i18n';

const defaultTransport = createRpcTransport();

configureRpcTransport(defaultTransport);
import { BackupNotifications } from '../pages/settings/data/notifications';
import { ModelUpdateNotifications } from './model-update-notifications';
import { OnboardingProvider } from './onboarding';

export function Providers({
  children,
  transport = defaultTransport,
  locale = 'english',
  renderApp = (content) => content
}: {
  children: ReactNode;
  transport?: RpcTransport;
  locale?: Locale;
  renderApp?: (content: ReactNode) => ReactNode;
}) {
  return (
    <RpcProvider transport={transport}>
      <TooltipProvider>
        <LanguageProvider locale={locale}>
          <Notifications>
            {renderApp(
              <>
                <SavedLanguage />
                <BackupNotifications />
                <ModelUpdateNotifications transport={transport} />
                <AssistantProvider>
                  <OnboardingProvider>{children}</OnboardingProvider>
                </AssistantProvider>
              </>
            )}
          </Notifications>
        </LanguageProvider>
      </TooltipProvider>
    </RpcProvider>
  );
}

function SavedLanguage() {
  const { data } = rpc.settings.appSettings.useQuery({});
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
