import { NoteIcon, OpenIcon, PageIcon, SourcesIcon } from '@study/icons';
import { contentInputKey, materialVersionIdSchema } from '@study/server/api';
import type { ContentInput, NoteId, PageId, PageVersionId, MaterialId } from '@study/server/api';
import { ErrorState, WorkspaceCard } from '@study/ui';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

export function MaterialSources({
  version,
  materialId
}: {
  version?: string;
  materialId: MaterialId;
}) {
  const { t } = useI18n();
  const state = useQuery(
    orpc.materials.version.queryOptions({
      input:
        version === undefined ? skipToken : { id: materialVersionIdSchema.parse(BigInt(version)) }
    })
  );
  const inputs = state.data?.material_id === materialId ? state.data.inputs : [];

  return (
    <>
      <WorkspaceCard.Caption>{t('PracticeEvidence')}</WorkspaceCard.Caption>
      {state.isError ? (
        <ErrorState layout="inline" title={t('PracticeLoadError')} />
      ) : (
        <EvidenceList inputs={inputs} />
      )}
      {state.isSuccess && inputs.length === 0 && (
        <WorkspaceCard.Caption>{t('PracticeNoEvidence')}</WorkspaceCard.Caption>
      )}
    </>
  );
}

export function EvidenceList({ inputs }: { inputs: readonly ContentInput[] }) {
  return inputs.map((input) => <EvidenceLink key={contentInputKey(input)} input={input} />);
}

function EvidenceLink({ input }: { input: ContentInput }) {
  switch (input.kind) {
    case 'page':
      return <SourcePage id={input.versionId} />;
    case 'source':
      return <SourceExtraction input={input} />;
    case 'note':
      return <CapturedNotebook requestId={input.contextId} />;
  }
}

function SourceExtraction({ input }: { input: Extract<ContentInput, { kind: 'source' }> }) {
  const { t } = useI18n();
  const source = useQuery(orpc.sources.get.queryOptions({ input: { id: input.sourceId } }));

  return (
    <WorkspaceCard.Item
      disabled={!source.data}
      render={
        source.data ? (
          <Link
            to="/sources/$sourceId"
            params={{ sourceId: String(input.sourceId) }}
            search={{
              sourceRevision: String(input.revision),
              sourceSnapshot: String(input.snapshotId)
            }}
          />
        ) : undefined
      }
    >
      <SourcesIcon aria-hidden="true" />
      <span>{source.data?.name ?? t(source.isError ? 'ReaderUnavailable' : 'LoadingStudy')}</span>
      {source.data && <OpenIcon aria-hidden="true" />}
    </WorkspaceCard.Item>
  );
}

function CapturedNotebook({ requestId }: { requestId: string }) {
  const { t } = useI18n();
  const capture = useQuery(orpc.notes.inspectNoteContext.queryOptions({ input: { requestId } }));

  return capture.data ? (
    <NotebookLink id={capture.data.noteId} />
  ) : (
    <WorkspaceCard.Item disabled>
      <NoteIcon aria-hidden="true" />
      <span>{t(capture.isError ? 'ReaderUnavailable' : 'LoadingStudy')}</span>
    </WorkspaceCard.Item>
  );
}

function NotebookLink({ id }: { id: NoteId }) {
  const { t } = useI18n();
  const note = useQuery(orpc.notes.get.queryOptions({ input: { id } }));

  return (
    <WorkspaceCard.Item
      disabled={!note.data}
      render={note.data ? <Link to="/notes/$noteId" params={{ noteId: id }} /> : undefined}
    >
      <NoteIcon aria-hidden="true" />
      <span>{note.data?.title ?? t(note.isError ? 'ReaderUnavailable' : 'LoadingStudy')}</span>
      {note.data && <OpenIcon aria-hidden="true" />}
    </WorkspaceCard.Item>
  );
}

function SourcePage({ id }: { id: PageVersionId }) {
  const { t } = useI18n();
  const version = useQuery(orpc.pages.version.queryOptions({ input: { id } }));

  return version.data ? (
    <PageLink id={version.data.pageId} version={id} />
  ) : (
    <WorkspaceCard.Item disabled>
      <PageIcon aria-hidden="true" />
      <span>{t(version.isError ? 'ReaderUnavailable' : 'LoadingStudy')}</span>
    </WorkspaceCard.Item>
  );
}

function PageLink({ id, version }: { id: PageId; version: PageVersionId }) {
  const { t } = useI18n();
  const page = useQuery(orpc.pages.get.queryOptions({ input: { id } }));

  return (
    <WorkspaceCard.Item
      disabled={!page.data}
      render={
        page.data ? (
          <Link
            to="/practice/study-notes/$pageId"
            params={{ pageId: String(id) }}
            search={{ pageVersion: String(version) }}
          />
        ) : undefined
      }
    >
      <PageIcon aria-hidden="true" />
      <span>{page.data?.title ?? t(page.isError ? 'ReaderUnavailable' : 'LoadingStudy')}</span>
      <OpenIcon aria-hidden="true" />
    </WorkspaceCard.Item>
  );
}
