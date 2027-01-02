import { InfoIcon, SparklesIcon } from '@study/icons';
import type { ErrorKind, ModelTier } from '@study/server/api';
import { Notice, NoticeAction, NoticeRetry, StatusMessage } from '@study/ui';
import type { ReactNode } from 'react';

import { settingsOffered } from '#client/lib/ai-failure.tsx';
import type { AiReadiness } from '#client/lib/ai-readiness.ts';
import { openAiSettings } from '#client/lib/ai-settings-dialog.ts';
import { useRefreshAiConfiguration } from '#client/lib/ai-settings.queries.ts';
import { useAiSetupReason } from '#client/lib/ai-setup.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useHeld } from '#client/lib/use-held.ts';

type Appearance = 'callout' | 'plain';

/** Stays in place while `checking` again, so the retry keeps the focus and its outcome is announced. */
function UnreachableNotice({
  checking,
  appearance
}: {
  checking: boolean;
  appearance?: Appearance;
}) {
  const { t } = useI18n();
  const refresh = useRefreshAiConfiguration();

  return (
    <Notice
      tone="warning"
      appearance={appearance}
      icon={<InfoIcon />}
      action={
        <NoticeRetry
          aria-disabled={checking || undefined}
          onClick={() => {
            if (!checking) refresh();
          }}
          label={t('Retry')}
        />
      }
    >
      {t(checking ? 'AiReadinessChecking' : 'AiReadinessUnavailable')}
    </Notice>
  );
}

/** A notice whose way out is the AI models settings, opened over the current page. */
export function AiSettingsNotice({
  tone,
  appearance,
  icon,
  children
}: {
  tone?: 'neutral' | 'warning';
  appearance?: Appearance;
  icon: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();

  return (
    <Notice
      tone={tone}
      appearance={appearance}
      icon={icon}
      action={
        <NoticeAction
          aria-haspopup="dialog"
          onClick={openAiSettings}
          shortLabel={t('AiReadinessConnectShort')}
        >
          {t('AiReadinessOpenSettings')}
        </NoticeAction>
      }
    >
      {children}
    </Notice>
  );
}

function SetupNotice({ tier, appearance }: { tier: ModelTier; appearance?: Appearance }) {
  const { t } = useI18n();
  const reason = useAiSetupReason(tier);

  return (
    <AiSettingsNotice appearance={appearance} icon={<SparklesIcon />}>
      {t(reason)}
    </AiSettingsNotice>
  );
}

/**
 * Explains why an AI control is blocked and offers the way out. A first readiness check is
 * only announced, so the notice does not flash while settings load.
 */
export function AiReadinessNotice({
  tier,
  state,
  failure,
  appearance
}: {
  tier: ModelTier;
  state: AiReadiness;
  /** What stopped the work shown beside the notice, which may already lead to Settings. */
  failure?: ErrorKind | null;
  appearance?: Appearance;
}) {
  const { t } = useI18n();

  const known = useHeld(state, state === 'checking');

  if (state === 'ready' || settingsOffered(state, failure)) return null;

  if (known === 'unavailable')
    return <UnreachableNotice checking={state === 'checking'} appearance={appearance} />;

  if (state === 'checking')
    return <StatusMessage variant="announcement">{t('AiReadinessChecking')}</StatusMessage>;

  return <SetupNotice tier={tier} appearance={appearance} />;
}
