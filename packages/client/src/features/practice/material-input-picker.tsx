import type { StaticMessageKey } from '@study/localization';
import { contentInputKey, hasTextualContent } from '@study/server/api';
import type { ContentInput, ProjectId, Source, ExactExtraction, SourceId } from '@study/server/api';
import { ErrorState, Loading, RetryButton, Settings } from '@study/ui';
import { useQueries, useQuery } from '@tanstack/react-query';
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

import { maximumSources, SourceSelectionToggle, withInputs } from './source-selection-toggle';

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

  const items = sources.data?.items ?? [];
  const extractions = useQueries({
    queries: items.map((source) =>
      orpc.sources.currentExtraction.queryOptions({ input: { id: source.id } })
    )
  });
  const ready = extractions.flatMap(({ data }) => (hasText(data) ? [sourceInput(data)] : []));
  const visible = new Set(items.map((source) => source.id));
  const chosen = new Set(
    inputs.flatMap((input) =>
      input.kind === 'source' && visible.has(input.sourceId) ? input.sourceId : []
    )
  );
  const unselected = ready.filter((input) => !chosen.has(input.sourceId));

  return (
    <Settings.Section
      title={t('UploadedMaterials')}
      actions={
        <SourceSelectionToggle
          group={t('UploadedMaterials')}
          selected={chosen.size}
          unselected={unselected.length}
          total={inputs.length}
          disabled={disabled}
          onSelect={() => onChange((previous) => withInputs(previous, unselected))}
          onClear={() =>
            onChange((previous) =>
              previous.filter((input) => input.kind !== 'source' || !visible.has(input.sourceId))
            )
          }
        />
      }
    >
      {sources.isPending && <Loading label={t('LoadingStudy')} layout="panel" />}
      {sources.isError && (
        <ErrorState
          layout="inline"
          title={t('QuizInputsError')}
          action={<RetryButton label={t('Retry')} onClick={() => void sources.refetch()} />}
        />
      )}
      <Settings.Group>
        {items.map((source, index) => (
          <MaterialInput
            key={String(source.id)}
            source={source}
            extraction={extractions[index]?.data}
            loading={extractions[index]?.isPending ?? true}
            inputs={inputs}
            onChange={onChange}
            disabled={disabled}
          />
        ))}
      </Settings.Group>
      {sources.isSuccess && !items.length && (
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

function hasText(extraction: ExactExtraction | null | undefined): extraction is ExactExtraction {
  return !!extraction?.document.blocks.some((block) => hasTextualContent(block.content));
}

function sourceInput({ sourceId, revision, snapshotId }: ExactExtraction) {
  return { kind: 'source' as const, sourceId, revision, snapshotId };
}

function MaterialInput({
  source,
  extraction,
  loading,
  inputs,
  onChange,
  disabled
}: {
  source: Source;
  extraction: ExactExtraction | null | undefined;
  loading: boolean;
  inputs: ContentInput[];
  onChange: Dispatch<SetStateAction<ContentInput[]>>;
  disabled: boolean;
}) {
  const job = useExtractionJob(source.id, source);
  const selected = inputs.find((input) => input.kind === 'source' && input.sourceId === source.id);
  const ready = hasText(extraction);
  const Icon = sourceIcons[source.kind];
  const description = useMaterialDescription(
    source.kind,
    loading,
    ready,
    extraction?.document.meta.pageCount,
    job
  );

  return (
    <Settings.ToggleRow
      icon={<Icon />}
      title={source.name}
      description={description}
      checked={!!selected}
      disabled={disabled || (!selected && (!ready || inputs.length >= maximumSources))}
      onCheckedChange={(checked) => {
        if (!checked && selected) {
          const key = contentInputKey(selected);

          onChange((previous) => previous.filter((input) => contentInputKey(input) !== key));
        } else if (hasText(extraction)) {
          onChange((previous) => withInputs(previous, [sourceInput(extraction)]));
        }
      }}
    />
  );
}

/** Says what keeps the material without text, so the disabled choice is not a dead end. */
function missingTextReason(job: ReturnType<typeof useExtractionJob>): StaticMessageKey {
  if (job.waitReason || job.providerFailure) return job.summary;

  return job.status === 'failed' ? job.sidebar : 'PracticeMaterialNeedsExtraction';
}

function useMaterialDescription(
  sourceKind: Source['kind'],
  loading: boolean,
  ready: boolean | undefined,
  pages: number | null | undefined,
  job: ReturnType<typeof useExtractionJob>
): string {
  const { t, count } = useI18n();
  const kind = t(`sourceKind.${sourceKind}`);

  if (loading) return t('LoadingStudy');

  if (ready) {
    const description = [kind];

    if (pages) description.push(count('page', pages));

    description.push(t('PracticeMaterialTextExtracted'));

    return description.join(' · ');
  }

  if (job.status === 'queued' || job.status === 'running') return t('PracticeMaterialExtracting');

  return `${kind} · ${t(missingTextReason(job))}`;
}
