import { contentInputKey, hasTextualContent } from '@study/contracts';
import type { ContentInput, ProjectId, Source, SourceId } from '@study/contracts';
import { ErrorState, Loading, RetryButton, Settings } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import type { Dispatch, SetStateAction } from 'react';

import { useExtractionJob } from '#client/features/source-library/index.ts';
import { orpc } from '#client/lib/api/index.ts';
import {
  CursorWindowActions,
  useCursorRecovery,
  useCursorWindow
} from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';
import { sourceIcons } from '#client/lib/source-icons.ts';

export function MaterialInputPicker({
  project,
  query,
  inputs,
  onChange,
  disabled
}: {
  project: ProjectId;
  query: string;
  inputs: ContentInput[];
  onChange: Dispatch<SetStateAction<ContentInput[]>>;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const window = useCursorWindow<SourceId>(String(project));
  const sources = useQuery(
    orpc.sources.list.queryOptions({
      input: {
        uploadedFor: project,
        ...(query ? { nameContains: query } : {}),
        limit: window.limit,
        before: window.cursor
      }
    })
  );

  useCursorRecovery(window, sources.error);

  return (
    <Settings.Section title={t('UploadedMaterials')}>
      {sources.isPending && <Loading label={t('LoadingStudy')} layout="panel" />}
      {sources.isError && (
        <ErrorState
          layout="inline"
          title={t('QuizInputsError')}
          action={<RetryButton label={t('Retry')} onClick={() => void sources.refetch()} />}
        />
      )}
      <Settings.Group>
        {sources.data?.items.map((source) => (
          <MaterialInput
            key={String(source.id)}
            source={source}
            inputs={inputs}
            onChange={onChange}
            disabled={disabled}
          />
        ))}
      </Settings.Group>
      {sources.isSuccess && !sources.data?.items.length && (
        <Settings.Feedback>
          {t(query ? 'PracticeSourcesNoMatch' : 'UploadedMaterialsEmpty')}
        </Settings.Feedback>
      )}
      <CursorWindowActions
        {...window}
        hasMore={!!sources.data?.next}
        pending={sources.isFetching}
        more={() => window.more(sources.data?.next)}
      />
    </Settings.Section>
  );
}

function MaterialInput({
  source,
  inputs,
  onChange,
  disabled
}: {
  source: Source;
  inputs: ContentInput[];
  onChange: Dispatch<SetStateAction<ContentInput[]>>;
  disabled: boolean;
}) {
  const localization = useI18n();
  const extraction = useQuery(
    orpc.sources.currentExtraction.queryOptions({ input: { id: source.id } })
  );
  const job = useExtractionJob(source.id, source);
  const current = extraction.data;
  const selected = inputs.find((input) => input.kind === 'source' && input.sourceId === source.id);
  const ready = current?.document.blocks.some((block) => hasTextualContent(block.content));
  const pages = current?.document.meta.pageCount;
  const Icon = sourceIcons[source.kind];
  const description = materialInputDescription(localization, {
    pending: extraction.isPending,
    ready,
    status: job.status,
    kind: source.kind,
    pages
  });

  return (
    <Settings.ToggleRow
      icon={<Icon />}
      title={source.name}
      description={description}
      checked={!!selected}
      disabled={disabled || (!selected && (!ready || inputs.length >= 20))}
      onCheckedChange={(checked) => {
        if (!checked && selected) {
          const key = contentInputKey(selected);

          onChange((previous) => previous.filter((input) => contentInputKey(input) !== key));
        } else if (current && ready) {
          onChange((previous) =>
            previous.length >= 20
              ? previous
              : [
                  ...previous,
                  {
                    kind: 'source',
                    sourceId: source.id,
                    revision: current.revision,
                    snapshotId: current.snapshotId
                  }
                ]
          );
        }
      }}
    />
  );
}

function materialInputDescription(
  { t, count }: ReturnType<typeof useI18n>,
  {
    pending,
    ready,
    status,
    kind,
    pages
  }: {
    pending: boolean;
    ready: boolean | undefined;
    status: ReturnType<typeof useExtractionJob>['status'];
    kind: Source['kind'];
    pages: number | null | undefined;
  }
) {
  if (pending) return t('LoadingStudy');

  const label = t(`sourceKind.${kind}`);

  if (ready)
    return [
      label,
      ...(pages ? [count('page', pages)] : []),
      t('PracticeMaterialTextExtracted')
    ].join(' · ');

  if (status === 'queued' || status === 'running') return t('PracticeMaterialExtracting');

  return `${label} · ${t('PracticeMaterialNeedsExtraction')}`;
}
