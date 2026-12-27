import { UploadIcon } from '@study/icons';
import type { IntegrationProvider } from '@study/server/api';
import { ErrorState, FileDropZone, FolderDropZone, Input, Settings, Spinner } from '@study/ui';
import { useState } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { appPresentation } from './presentation';
import type { ChosenExport, useIntegrations } from './use-integrations';

type Model = ReturnType<typeof useIntegrations>;

/** How to get the notes out of one app, and where to hand them over. */
export function AppPage({ app, model }: { app: IntegrationProvider; model: Model }) {
  const { t } = useI18n();
  const presentation = appPresentation(app.id);
  const steps = presentation?.steps;
  const sourceName = presentation?.sourceName;
  const [name, setName] = useState(sourceName ? t(sourceName) : '');
  const isFolder = app.source?.kind === 'folder';

  return (
    <>
      {steps && (
        <Settings.Section title={t('IntegrationSteps')}>
          <Settings.Steps>
            {steps.map((step) => (
              <li key={step}>{t(step)}</li>
            ))}
          </Settings.Steps>
        </Settings.Section>
      )}
      <Settings.Section title={t('IntegrationChoose')} busy={model.preview.isPending}>
        <Settings.Group>
          <Settings.Row
            title={t('IntegrationName')}
            description={t('IntegrationIdentityHelp')}
            width="wide"
          >
            <Input
              aria-label={t('IntegrationName')}
              value={name}
              placeholder={t(isFolder ? 'IntegrationNameFolder' : 'IntegrationNameFile')}
              maxLength={200}
              disabled={model.busy}
              onChange={(event) => setName(event.target.value)}
            />
          </Settings.Row>
        </Settings.Group>
        <ExportDropZone
          app={app}
          pending={model.preview.isPending}
          onChoose={(chosen) => void model.previewExport(app.id, name, chosen)}
        />
        {model.preview.isError && <ErrorState title={t('IntegrationReadError')} />}
      </Settings.Section>
    </>
  );
}

function ExportDropZone({
  app,
  pending,
  onChoose
}: {
  app: IntegrationProvider;
  pending: boolean;
  onChoose: (chosen: ChosenExport) => void;
}) {
  const { t } = useI18n();
  const { source } = app;

  if (!source) return null;

  const zone = {
    disabled: pending,
    icon: pending ? <Spinner label={t('IntegrationScanning')} /> : <UploadIcon />,
    hint: t('IntegrationLimit')
  };

  if (source.kind === 'folder')
    return (
      <FolderDropZone
        {...zone}
        label={t(pending ? 'IntegrationScanning' : 'IntegrationChooseFolder')}
        onFolder={onChoose}
      />
    );

  return (
    <FileDropZone
      {...zone}
      label={
        pending
          ? t('IntegrationScanning')
          : t('IntegrationChooseFile', { extension: source.extension })
      }
      accept={source.extension}
      onFile={onChoose}
    />
  );
}
