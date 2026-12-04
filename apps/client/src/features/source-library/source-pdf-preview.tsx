import type { SourceId } from '@study/contracts';
import { ErrorState, Loading, LoadingSkeleton, RetryButton } from '@study/ui';
import { lazy, Suspense, useState } from 'react';

import { useQuery } from '@tanstack/react-query';
import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { toStudyError } from '#client/lib/study-client/errors.ts';

import { digestHex } from './digest';

const PdfViewer = lazy(() => import('./pdf-viewer'));

/** A PDF original; a named material says which file is opening while its bytes load. */
export function SourcePdfPreview({ sourceId, name }: { sourceId: SourceId; name?: string }) {
  const { t } = useI18n();
  const original = useQuery(orpc.sources.sourceExport.queryOptions({ input: { id: sourceId } }));
  const [loaded, setLoaded] = useState<{ digest: string; file: Blob }>();
  const loading =
    name === undefined ? (
      <Loading label={t('PdfLoading')} layout="panel" />
    ) : (
      <MaterialOpening name={name} />
    );

  if (original.isError)
    return (
      <ErrorState
        title={t(
          toStudyError(original.error).kind === 'not_found' ? 'PdfMissing' : 'PdfFileReadFailed'
        )}
        action={<RetryButton label={t('Retry')} onClick={() => void original.refetch()} />}
      />
    );

  if (!original.data) return loading;

  // Live reads can deliver fresh byte arrays for the same original.
  const digest = digestHex(original.data.source.sha256);

  if (loaded?.digest !== digest) {
    const file = new Blob([new Uint8Array(original.data.bytes)], { type: 'application/pdf' });

    setLoaded({ digest, file });

    return loading;
  }

  return (
    <Suspense fallback={loading}>
      <PdfViewer file={loaded.file} />
    </Suspense>
  );
}

/** A material's content placeholder while its original loads. */
export function MaterialOpening({ name }: { name: string }) {
  const { t } = useI18n();

  return <LoadingSkeleton label={t('MaterialOpening', { name })} />;
}
