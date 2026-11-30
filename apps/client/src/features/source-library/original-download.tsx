import type { SourceId } from '@study/contracts';
import { DownloadIcon } from '@study/icons';
import { Button, ErrorState, IconButton, RetryButton, SourceReader } from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

import { useSourceExport } from './source-export.queries';

export function OriginalDownload({
  sourceId,
  revision,
  variant = 'icon'
}: {
  sourceId: SourceId;
  revision?: bigint;
  /** Material side cards list the download as a labelled row; a file Study cannot open offers a button. */
  variant?: 'icon' | 'row' | 'button';
}) {
  const { t } = useI18n();
  const download = useSourceExport(sourceId, revision);
  const action = { disabled: download.pending > 0, onClick: () => void download.mutate(undefined) };

  return (
    <>
      {variant === 'row' ? (
        <SourceReader.InfoAction type="button" {...action}>
          <DownloadIcon aria-hidden="true" />
          {t('ReaderOriginal')}
        </SourceReader.InfoAction>
      ) : variant === 'button' ? (
        <Button variant="outline" {...action}>
          <DownloadIcon aria-hidden="true" />
          {t('ReaderOriginal')}
        </Button>
      ) : (
        <IconButton size="icon-sm" label={t('ReaderOriginal')} {...action}>
          <DownloadIcon aria-hidden="true" />
        </IconButton>
      )}
      {download.error && (
        <ErrorState
          title={t('ReaderOriginalUnavailable')}
          action={<RetryButton label={t('Retry')} onClick={action.onClick} />}
        />
      )}
    </>
  );
}
