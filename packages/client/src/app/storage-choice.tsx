import { DesktopIcon, GlobeIcon } from '@study/icons';
import { Field, Input, Onboarding, Settings } from '@study/ui';
import { useState } from 'react';
import type { KeyboardEvent } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';
import type { StorageChoiceModel } from '#client/lib/storage-mode.queries.ts';

type Turso = { url: string; token: string };

/** The browser build's required first-run step: where the library lives. */
export function StorageChoice({ model }: { model: StorageChoiceModel }) {
  const { t } = useI18n();
  const [turso, setTurso] = useState<Turso>();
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

function TursoFields({
  value,
  disabled,
  onChange,
  onSubmit
}: {
  value: Turso;
  disabled: boolean;
  onChange: (value: Turso) => void;
  onSubmit: () => void;
}) {
  const { t } = useI18n();
  const submitOnEnter = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || disabled) return;

    event.preventDefault();
    onSubmit();
  };

  return (
    <>
      <Field label={t('StorageTursoUrl')}>
        <Input
          value={value.url}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          onValueChange={(url) => onChange({ ...value, url })}
          onKeyDown={submitOnEnter}
        />
      </Field>
      <Field label={t('StorageTursoToken')}>
        <Input
          type="password"
          value={value.token}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          onValueChange={(token) => onChange({ ...value, token })}
          onKeyDown={submitOnEnter}
        />
      </Field>
    </>
  );
}
