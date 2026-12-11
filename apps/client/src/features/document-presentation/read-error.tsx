import { RetryButton, ErrorState } from '@study/ui';

import { toStudyError } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

/** Exact content failures preserve their selected identity and offer an explicit retry. */

export function ContentReadError({ error, retry }: { error: unknown; retry?: () => void }) {
  const { t } = useI18n();

  return (
    <ErrorState
      title={t('ErrorStateTitle')}
      description={t(
        toStudyError(error).kind === 'not_found' ? 'ReaderUnavailable' : 'ReaderReadFailed'
      )}
      action={
        retry && <RetryButton size="sm" variant="outline" onClick={retry} label={t('Retry')} />
      }
    />
  );
}
