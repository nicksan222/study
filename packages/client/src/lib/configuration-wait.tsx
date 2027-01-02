import { PauseIcon } from '@study/icons';
import type { StaticMessageKey } from '@study/localization';
import type { ConfigurationWaitReason } from '@study/server/api';

import { AiSettingsNotice } from '#client/lib/ai-readiness-notice.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

export const configurationWaits = {
  auth: 'NoteWaitAuth',
  config: 'NoteWaitConfig',
  model_unavailable: 'NoteWaitModel'
} as const satisfies Record<ConfigurationWaitReason, string>;

/**
 * Says why started work is paused. It continues by itself once the AI models settings allow it.
 * Beside something that still works, `labels` name what is paused.
 */
export function ConfigurationWait({
  reason,
  labels = configurationWaits
}: {
  reason: ConfigurationWaitReason;
  labels?: Record<ConfigurationWaitReason, StaticMessageKey>;
}) {
  const { t } = useI18n();

  return (
    <AiSettingsNotice tone="warning" icon={<PauseIcon />}>
      {t(labels[reason])}
    </AiSettingsNotice>
  );
}
