import { Button, Settings } from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';
import { promptWebInstall, useWebInstall } from '#client/lib/web-install.ts';

const copy = {
  prompt: { title: 'InstallPromptTitle', description: 'InstallPromptDescription' },
  'home-screen': { title: 'InstallHomeScreenTitle', description: 'InstallHomeScreenDescription' },
  dock: { title: 'InstallDockTitle', description: 'InstallDockDescription' },
  installed: { title: 'InstallDoneTitle', description: 'InstallDoneDescription' },
  unavailable: { title: 'InstallLaterTitle', description: 'InstallLaterDescription' }
} as const;

/** Installs the web app, or says where Safari keeps the command. */
export function InstallStep() {
  const { t } = useI18n();
  const install = useWebInstall();
  const { title, description } = copy[install];

  return (
    <Settings.Section>
      <Settings.Group>
        <Settings.Row title={t(title)} description={t(description)}>
          {install === 'prompt' ? (
            <Button variant="outline" onClick={() => void promptWebInstall().catch(() => {})}>
              {t('InstallAction')}
            </Button>
          ) : null}
        </Settings.Row>
      </Settings.Group>
      {(install === 'home-screen' || install === 'dock') && (
        <Settings.Intro>{t('InstallSeparateLibrary')}</Settings.Intro>
      )}
    </Settings.Section>
  );
}
