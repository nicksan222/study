import { Button, Settings } from '@study/ui';
import { useState } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';
import { isInstallable, promptWebInstall, useWebInstall } from '#client/lib/web-install.ts';

const copy = {
  prompt: { title: 'InstallPromptTitle', description: 'InstallPromptDescription' },
  'home-screen': { title: 'InstallHomeScreenTitle', description: 'InstallHomeScreenDescription' },
  dock: { title: 'InstallDockTitle', description: 'InstallDockDescription' },
  installed: { title: 'InstallDoneTitle', description: 'InstallDoneDescription' },
  unavailable: { title: 'InstallLaterTitle', description: 'InstallLaterDescription' }
} as const;

function InstallButton() {
  const { t } = useI18n();

  return (
    <Button variant="outline" onClick={() => void promptWebInstall().catch(() => {})}>
      {t('InstallAction')}
    </Button>
  );
}

/** Installs the web app, or says where Safari keeps the command. */
export function InstallStep() {
  const { t } = useI18n();
  const install = useWebInstall();
  const { title, description } = copy[install];

  return (
    <Settings.Section>
      <Settings.Group>
        <Settings.Row title={t(title)} description={t(description)}>
          {install === 'prompt' ? <InstallButton /> : null}
        </Settings.Row>
      </Settings.Group>
      {(install === 'home-screen' || install === 'dock') && (
        <Settings.Intro>{t('InstallSeparateLibrary')}</Settings.Intro>
      )}
    </Settings.Section>
  );
}

/**
 * The same offer after setup. It stays once shown, so answering the browser's dialog leaves the
 * outcome in place. Safari's copy says that work already on this page stays here.
 */
export function InstallSetting() {
  const { t } = useI18n();
  const install = useWebInstall();
  const installable = isInstallable(install);
  const [offered, setOffered] = useState(installable);

  if (installable && !offered) setOffered(true);

  if (!installable && !offered) return null;

  const { title, description } = copy[install];
  const steps = t(description);

  return (
    <Settings.Row
      title={t(installable ? 'OnboardingInstallTitle' : title)}
      description={
        install === 'home-screen' || install === 'dock'
          ? `${steps} ${t('InstallStartsEmpty')}`
          : steps
      }
    >
      {install === 'prompt' ? <InstallButton /> : null}
    </Settings.Row>
  );
}
