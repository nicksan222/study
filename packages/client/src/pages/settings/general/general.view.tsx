import { Language } from '@study/server/api';
import { RetryButton, Loading, Settings } from '@study/ui';

import { ReplayOnboarding } from '#client/features/onboarding/index.tsx';
import { InstallSetting } from '#client/features/onboarding/install.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

import type { useGeneralSettings } from './use-general';

export function GeneralSettingsView({
  model,
  showReplay = true
}: {
  model: ReturnType<typeof useGeneralSettings>;
  showReplay?: boolean;
}) {
  const { t } = useI18n();

  return (
    <Settings.Section title={showReplay ? t('GeneralSettingsTitle') : undefined}>
      {model.error && (
        <Settings.Status
          action={
            <RetryButton variant="outline" size="sm" onClick={model.retry} label={t('Retry')} />
          }
        >
          {t('GeneralSettingsError')}
        </Settings.Status>
      )}
      {model.loading && !model.error && <Loading label={t('LoadingSettings')} layout="panel" />}
      {model.data && (
        <Settings.Group>
          <Settings.SelectRow
            title={t('GeneralSettingsLanguage')}
            description={showReplay ? t('GeneralSettingsLanguageDescription') : undefined}
            value={model.data.language === Language.ITALIAN ? 'italian' : 'english'}
            options={[
              { value: 'english', label: t('EnglishOwnName') },
              { value: 'italian', label: t('ItalianOwnName') }
            ]}
            onValueChange={model.setLanguage}
            disabled={model.pending}
          />
          {showReplay && <InstallSetting />}
          {showReplay && <ReplayOnboarding />}
        </Settings.Group>
      )}
    </Settings.Section>
  );
}
