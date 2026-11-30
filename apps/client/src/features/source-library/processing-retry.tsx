import type { SourceId } from '@study/contracts';
import { rpc } from '@study/contracts/react';
import { Button, StatusMessage } from '@study/ui';
import type { ReactNode } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

export function ProcessingRetry({
  sourceId,
  revision,
  variant = 'ghost',
  icon
}: {
  sourceId: SourceId;
  revision: number;
  /** Failure banners use the outlined recovery action. */
  variant?: 'ghost' | 'outline';
  icon?: ReactNode;
}) {
  const { t } = useI18n();
  const retry = rpc.sources.requestProcessing.useMutation();

  return (
    <>
      <Button
        size="sm"
        variant={variant}
        disabled={retry.pending > 0}
        onClick={() => void retry.mutate({ id: sourceId, expectedRevision: revision })}
      >
        {icon}
        {t('UploadedMaterialsRetry')}
      </Button>
      {retry.error && <StatusMessage>{t('UploadedMaterialsRetryFailed')}</StatusMessage>}
    </>
  );
}
