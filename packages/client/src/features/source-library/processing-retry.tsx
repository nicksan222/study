import type { SourceId } from '@study/server/api';
import { Button, StatusMessage } from '@study/ui';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

export function ProcessingRetry({
  sourceId,
  revision,
  variant = 'ghost',
  icon
}: {
  sourceId: SourceId;
  revision: number;
  /** A failure banner leads with this action, unless Settings must come first. */
  variant?: 'ghost' | 'outline' | 'default';
  icon?: ReactNode;
}) {
  const { t } = useI18n();
  const retry = useMutation(orpc.sources.requestProcessing.mutationOptions());

  return (
    <>
      <Button
        size="sm"
        variant={variant}
        disabled={retry.isPending}
        onClick={() => retry.mutate({ id: sourceId, expectedRevision: revision })}
      >
        {icon}
        {t('UploadedMaterialsRetry')}
      </Button>
      {retry.error && <StatusMessage>{t('UploadedMaterialsRetryFailed')}</StatusMessage>}
    </>
  );
}
