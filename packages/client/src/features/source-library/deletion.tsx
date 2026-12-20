import type { Source } from '@study/server/api';
import { Button, DangerDialog, ErrorState, Loading } from '@study/ui';
import type { ReactNode } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { useSourceDeletion } from './deletion.queries';

export function SourceDeletion({
  source,
  onDeleted,
  renderTrigger
}: {
  source: Source;
  onDeleted: () => void;
  renderTrigger: (show: () => void) => ReactNode;
}) {
  const view = useSourceDeletion(source.id, onDeleted);

  return (
    <>
      {renderTrigger(view.show)}
      <SourceDeletionDialog source={source} view={view} />
    </>
  );
}

/** The confirmation itself, for callers that open it from somewhere other than one trigger. */
export function SourceDeletionDialog({
  source,
  view
}: {
  source: Source;
  view: ReturnType<typeof useSourceDeletion>;
}) {
  const { t } = useI18n();
  const blocked =
    !view.preview.data || view.preview.isError || view.preview.data.blockedBy.length > 0;

  return (
    <DangerDialog
      open={view.open}
      onOpenChange={view.setOpen}
      title={t('SourceDeleteTitle')}
      description={t('SourceDeleteHelp')}
      confirmLabel={t('SourceDeleteConfirm')}
      cancelLabel={t('Cancel')}
      pending={view.remove.isPending}
      disabled={blocked || view.preview.isFetching}
      confirmation={{
        identity: String(source.id),
        value: source.name,
        label: t('SourceDeleteName')
      }}
      onConfirm={() => view.remove.mutate()}
    >
      {view.preview.isFetching && <Loading label={t('LoadingStudy')} />}
      {view.preview.data && (
        <>
          <p>
            {t('SourceDeleteRevisions')}: {String(view.preview.data.revisionCount)}
          </p>
          <p>
            {t('SourceDeleteExtractions')}: {String(view.preview.data.extractionCount)}
          </p>
          {view.preview.data.blockedBy.map((reason) => (
            <p key={reason}>
              {t(reason === 'exact_inputs' ? 'SourceDeleteExactPins' : 'SourceDeleteImagePins')}
            </p>
          ))}
        </>
      )}
      {(view.preview.error || view.remove.error) && (
        <ErrorState
          title={t('SourceDeleteFailed')}
          action={<Button onClick={() => void view.preview.refetch()}>{t('PagePreview')}</Button>}
        />
      )}
    </DangerDialog>
  );
}
