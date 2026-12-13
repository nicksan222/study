import { Field, Input } from '@study/ui';
import type { KeyboardEvent } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

export type TursoConnection = { url: string; token: string };

/** The database URL and token that connect a library to Turso; Enter submits them. */
export function TursoFields({
  value,
  disabled,
  onChange,
  onSubmit
}: {
  value: TursoConnection;
  disabled: boolean;
  onChange: (value: TursoConnection) => void;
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
