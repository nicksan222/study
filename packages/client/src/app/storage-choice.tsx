import { DesktopIcon, GlobeIcon } from '@study/icons';
import { Onboarding, Settings } from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';
import type { StorageChoiceModel } from '#client/lib/storage-mode.queries.ts';

/** The browser build's required first-run step: where the library lives. */
export function StorageChoice({ model }: { model: StorageChoiceModel }) {
  const { t } = useI18n();

  return (
    <Onboarding
      open={model.ask}
      appName={t('AppName')}
      title={t('StorageChoiceTitle')}
      description={t('StorageChoiceDescription')}
      visual={
        <Settings.ChoiceGroup label={t('StorageChoiceTitle')}>
          <Settings.Choice
            label={t('StorageLocal')}
            description={t('StorageLocalHelp')}
            selected
            onSelect={() => {}}
          >
            <DesktopIcon aria-hidden="true" />
          </Settings.Choice>
          <Settings.Choice
            label={t('StorageTurso')}
            description={t('StorageTursoUnavailable')}
            selected={false}
            disabled
            onSelect={() => {}}
          >
            <GlobeIcon aria-hidden="true" />
          </Settings.Choice>
        </Settings.ChoiceGroup>
      }
      steps={[]}
      step={0}
      backLabel={t('Back')}
      nextLabel={t(model.pending ? 'Saving' : 'OnboardingNext')}
      closeLabel={t('Close')}
      pending={model.pending}
      error={model.failed ? t('StorageChoiceFailed') : undefined}
      onBack={() => {}}
      onNext={model.chooseLocal}
      onClose={() => {}}
    />
  );
}
