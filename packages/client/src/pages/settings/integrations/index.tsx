import { ErrorState, Loading, RetryButton, Settings } from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

import { AppMark, useAppName } from './app-mark';
import { AppPage } from './app-page';
import { Catalogue } from './catalogue';
import { appPresentation } from './presentation';
import { RunPage } from './run-page';
import { useIntegrations } from './use-integrations';

type Model = ReturnType<typeof useIntegrations>;

export function IntegrationsSettings({ onOpenNote }: { onOpenNote: () => void }) {
  const model = useIntegrations();

  return (
    <>
      <div hidden={Boolean(model.app || model.run)}>
        <CatalogueState model={model} />
      </div>
      <OpenedPage model={model} onOpenNote={onOpenNote} />
    </>
  );
}

function CatalogueState({ model }: { model: Model }) {
  const { t } = useI18n();
  const { imports, providers } = model;

  if (imports.isError || providers.isError)
    return (
      <ErrorState
        title={t('IntegrationError')}
        action={
          <RetryButton
            label={t('Retry')}
            onClick={() => {
              void imports.refetch();
              void providers.refetch();
            }}
          />
        }
      />
    );

  if (!imports.data || !providers.data)
    return <Loading label={t('LoadingSettings')} layout="panel" />;

  return (
    <Catalogue
      providers={providers.data}
      imports={imports.data}
      onOpenApp={model.openApp}
      onOpenRun={model.openRun}
    />
  );
}

/** An app's page gives way to its import in place, so going back leads to the catalogue. */
function OpenedPage({ model, onOpenNote }: { model: Model; onOpenNote: () => void }) {
  const { t } = useI18n();
  const appName = useAppName();
  const { app, run } = model;

  if (run) {
    const name = appName(run.providerId);

    return (
      <Settings.Subpage
        page={run.id}
        title={run.sourceKey}
        // An import that kept its app's name would only repeat it.
        description={run.sourceKey === name ? undefined : name}
        icon={<AppMark providerId={run.providerId} />}
        back={t('IntegrationsTitle')}
        onBack={model.close}
      >
        <RunPage model={model} run={run} onOpenNote={onOpenNote} />
      </Settings.Subpage>
    );
  }

  if (!app) return null;

  const about = appPresentation(app.id)?.about;

  return (
    <Settings.Subpage
      page={app.id}
      title={appName(app.id)}
      description={about && t(about)}
      icon={<AppMark providerId={app.id} />}
      back={t('IntegrationsTitle')}
      onBack={model.close}
    >
      <AppPage key={app.id} app={app} model={model} />
    </Settings.Subpage>
  );
}
