import type { IntegrationImport, IntegrationProvider } from '@study/server/api';
import { Badge, Settings } from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

import { AppMark, useAppName } from './app-mark';
import { appPresentation, foundNothing, statusLabels } from './presentation';

const statusVariants = {
  preview: 'info',
  running: 'info',
  completed: 'secondary',
  cancelled: 'outline',
  failed: 'destructive'
} as const satisfies Record<IntegrationImport['status'], string>;

export function Catalogue({
  providers,
  imports,
  onOpenApp,
  onOpenRun
}: {
  providers: readonly IntegrationProvider[];
  imports: readonly IntegrationImport[];
  onOpenApp: (id: string) => void;
  onOpenRun: (run: IntegrationImport) => void;
}) {
  const { t, count, date } = useI18n();
  const appName = useAppName();

  return (
    <>
      <Settings.Section title={t('IntegrationSources')}>
        <Settings.Intro>{t('IntegrationIntro')}</Settings.Intro>
        <Settings.Grid>
          {providers
            .filter((provider) => provider.source)
            .map(({ id }) => {
              const about = appPresentation(id)?.about;

              return (
                <Settings.Item
                  key={id}
                  icon={<AppMark providerId={id} />}
                  label={appName(id)}
                  description={about && t(about)}
                  onClick={() => onOpenApp(id)}
                />
              );
            })}
        </Settings.Grid>
      </Settings.Section>
      <Settings.Section title={t('IntegrationHistory')}>
        {imports.length ? (
          <Settings.Group>
            {imports.map((run) => (
              <Settings.Item
                key={run.id}
                icon={<AppMark providerId={run.providerId} />}
                label={run.sourceKey}
                description={[
                  // An import that kept its app's name would only repeat it.
                  run.sourceKey !== appName(run.providerId) && appName(run.providerId),
                  !foundNothing(run) && count('note', run.items.length),
                  date(run.createdAtMs / 1000)
                ]
                  .filter(Boolean)
                  .join(' · ')}
                status={
                  foundNothing(run) ? (
                    <Badge variant="outline">{t('IntegrationNothing')}</Badge>
                  ) : (
                    <Badge variant={statusVariants[run.status]}>
                      {t(statusLabels[run.status])}
                    </Badge>
                  )
                }
                onClick={() => onOpenRun(run)}
              />
            ))}
          </Settings.Group>
        ) : (
          <Settings.Empty>{t('IntegrationHistoryEmpty')}</Settings.Empty>
        )}
      </Settings.Section>
    </>
  );
}
