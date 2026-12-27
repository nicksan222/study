import { BrandMark } from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

import { appPresentation } from './presentation';

export function useAppName() {
  const { t } = useI18n();

  return (providerId: string) => {
    const name = appPresentation(providerId)?.name;

    return name ? t(name) : providerId;
  };
}

export function AppMark({ providerId }: { providerId: string }) {
  const appName = useAppName();

  return <BrandMark brand={appPresentation(providerId)?.brand} name={appName(providerId)} />;
}
