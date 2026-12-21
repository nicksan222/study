import { PauseIcon } from '@study/icons';
import type { ConfigurationWaitReason } from '@study/server/api';
import { Notice, NoticeAction } from '@study/ui';
import { Link } from '@tanstack/react-router';

import { useI18n } from '#client/lib/i18n.tsx';

const labels = {
  auth: 'NoteWaitAuth',
  config: 'NoteWaitConfig',
  model_unavailable: 'NoteWaitModel'
} as const;

export function ConfigurationWait({ reason }: { reason: ConfigurationWaitReason }) {
  const { t } = useI18n();

  return (
    <Notice
      tone="warning"
      icon={<PauseIcon />}
      action={
        <NoticeAction render={<Link to="/settings" />}>{t('AiReadinessOpenSettings')}</NoticeAction>
      }
    >
      {t(labels[reason])}
    </Notice>
  );
}
