import type { SourceId } from '@study/server/api';
import { StatusMessage } from '@study/ui';
import { useMutation } from '@tanstack/react-query';

import { AiFailureActions } from '#client/lib/ai-failure.tsx';
import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import type { ExtractionJob } from './extraction-job';

/** The way out of an extraction that stopped or waits for Settings. */
export function ExtractionFailureActions({
  sourceId,
  job,
  allowRetry = true,
  quiet
}: {
  sourceId: SourceId;
  job: ExtractionJob;
  allowRetry?: boolean;
  quiet?: boolean;
}) {
  const { t } = useI18n();
  const retry = useMutation(orpc.sources.requestProcessing.mutationOptions());
  const revision = allowRetry ? job.retryRevision : undefined;

  return (
    <AiFailureActions
      kind={job.waitReason ?? job.providerFailure?.kind}
      quiet={quiet}
      retry={
        revision === undefined
          ? undefined
          : {
              label: t('UploadedMaterialsRetry'),
              disabled: retry.isPending,
              onClick: () => retry.mutate({ id: sourceId, expectedRevision: revision })
            }
      }
    >
      {retry.error && <StatusMessage>{t('UploadedMaterialsRetryFailed')}</StatusMessage>}
    </AiFailureActions>
  );
}
