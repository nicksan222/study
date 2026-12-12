import { DocumentSourceIcon } from '@study/icons';
import { mediaSize } from '@study/localization';
import type { Source, SourcePreview } from '@study/server/api';
import { DelimitedGrid, Loading, SourceReader, StatusMessage } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { Suspense } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { ContentReadError } from '../document-presentation';

const unavailableLabels = {
  size: 'MaterialDataTooLarge',
  invalid: 'MaterialDataInvalid',
  unsupported: 'UploadedMaterialsPreviewUnavailable'
} as const;

export function DataAttachmentPreview({ source }: { source: Source }) {
  const { t } = useI18n();
  const state = useQuery(orpc.sources.preview.queryOptions({ input: { id: source.id } }));

  if (state.error)
    return <ContentReadError error={state.error} retry={() => void state.refetch()} />;

  if (!state.data) return <Loading label={t('LoadingStudy')} />;

  return <DataPreviewBody source={source} preview={state.data} />;
}

function DataPreviewBody({ source, preview }: { source: Source; preview: SourcePreview }) {
  const { t, locale } = useI18n();

  if (preview.kind === 'unavailable')
    return (
      <SourceReader.AttachmentPreview aria-label={t('MaterialPreview')}>
        <SourceReader.AttachmentPaper>
          <DocumentSourceIcon aria-hidden="true" />
          <SourceReader.AttachmentNotice>
            {t(`sourceKind.${source.kind}`)} · {mediaSize(locale, Number(source.sizeBytes))}
          </SourceReader.AttachmentNotice>
          <StatusMessage>{t(unavailableLabels[preview.reason])}</StatusMessage>
        </SourceReader.AttachmentPaper>
      </SourceReader.AttachmentPreview>
    );

  return (
    <SourceReader.AttachmentPreview aria-label={t('MaterialPreview')}>
      {preview.rows.length ? (
        <Suspense fallback={<Loading label={t('LoadingStudy')} />}>
          <DelimitedGrid
            columns={preview.columns}
            rows={preview.rows}
            rowLabel={t('MaterialDataRow')}
          />
        </Suspense>
      ) : (
        <StatusMessage>{t('MaterialDataTableEmpty')}</StatusMessage>
      )}
      {preview.limited && <StatusMessage>{t('MaterialDataTableLimited')}</StatusMessage>}
    </SourceReader.AttachmentPreview>
  );
}
