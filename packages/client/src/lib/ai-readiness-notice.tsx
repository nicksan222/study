import { InfoIcon, SparklesIcon } from '@study/icons';
import { Notice, NoticeAction, StatusMessage } from '@study/ui';
import { Link } from '@tanstack/react-router';

import type { AiReadiness } from '#client/lib/ai-readiness.ts';
import { useI18n } from '#client/lib/i18n.tsx';

/**
 * Explains why an AI control is blocked and offers the way out. A quick readiness check is
 * only announced, so the notice does not flash while settings load.
 */
export function AiReadinessNotice({
  state,
  setupLabel,
  onOpenSettings,
  appearance
}: {
  state: AiReadiness;
  setupLabel?: string;
  onOpenSettings?: () => void;
  appearance?: 'callout' | 'plain';
}) {
  const { t } = useI18n();

  if (state === 'ready') return null;

  if (state === 'checking')
    return <StatusMessage variant="announcement">{t('AiReadinessChecking')}</StatusMessage>;

  if (state === 'unavailable')
    return (
      <Notice tone="warning" appearance={appearance} icon={<InfoIcon />}>
        {t('AiReadinessUnavailable')}
      </Notice>
    );

  return (
    <Notice
      appearance={appearance}
      icon={<SparklesIcon />}
      action={
        onOpenSettings ? (
          <NoticeAction onClick={onOpenSettings} shortLabel={t('AiReadinessConnectShort')}>
            {t('AiReadinessOpenSettings')}
          </NoticeAction>
        ) : (
          <NoticeAction render={<Link to="/settings" />} shortLabel={t('AiReadinessConnectShort')}>
            {t('AiReadinessOpenSettings')}
          </NoticeAction>
        )
      }
    >
      {setupLabel || t('AiReadinessSetup')}
    </Notice>
  );
}
