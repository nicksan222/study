import { DesktopIcon, GlobeIcon } from '@study/icons';
import { Onboarding, Settings } from '@study/ui';
import { useState } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';
import type { StorageChoiceModel } from '#client/lib/storage-mode.queries.ts';
import { TursoFields } from '#client/lib/turso-fields.tsx';
import type { TursoConnection } from '#client/lib/turso-fields.tsx';

/** The browser build's required first-run step: where the library lives. */
export function StorageChoice({ model }: { model: StorageChoiceModel }) {
  const { t } = useI18n();
  const [turso, setTurso] = useState<TursoConnection>();
  const failure = turso ? model.tursoFailure : model.localFailed && 'StorageChoiceFailed';
  const next = () => (turso ? model.connectTurso(turso) : model.chooseLocal());

  return (
    <Onboarding
      open={model.ask}
      appName={t('AppName')}
      title={t('StorageChoiceTitle')}
      description={t('StorageChoiceDescription')}
      visual={
        <>
          <Settings.ChoiceGroup label={t('StorageChoiceTitle')}>
            <Settings.Choice
              label={t('StorageLocal')}
              description={t('StorageLocalHelp')}
              selected={!turso}
              onSelect={() => setTurso(undefined)}
            >
              <DesktopIcon aria-hidden="true" />
            </Settings.Choice>
            <Settings.Choice
              label={t('StorageTurso')}
              description={t('StorageTursoHelp')}
              selected={Boolean(turso)}
              onSelect={() => setTurso((current) => current ?? { url: '', token: '' })}
            >
              <GlobeIcon aria-hidden="true" />
            </Settings.Choice>
          </Settings.ChoiceGroup>
          {turso && (
            <TursoFields
              value={turso}
              disabled={model.pending}
              onChange={setTurso}
              onSubmit={next}
            />
          )}
        </>
      }
      steps={[]}
      step={0}
      backLabel={t('Back')}
      nextLabel={t(model.pending ? 'Saving' : 'OnboardingNext')}
      closeLabel={t('Close')}
      pending={model.pending}
      error={failure ? t(failure) : undefined}
      onBack={() => {}}
      onNext={next}
      onClose={() => {}}
    />
  );
}
