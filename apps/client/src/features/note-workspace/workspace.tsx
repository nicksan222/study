import type { ProjectId, NoteId } from '@study/server/api';
import { toastManager, WorkspaceCard, WorkspaceSurface } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import type { DragEvent, ClipboardEvent, ReactNode } from 'react';
import { useEffect, useState } from 'react';

import { useListedSubject } from '#client/features/subjects/index.ts';
import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useLocalCell } from '#client/lib/local-state.ts';
import { preferredProject, searchProjectId } from '#client/lib/navigation/search-project.ts';

import { NoteDeletion, NoteDeleteDialog } from './deletion';
import { deletionAttempt, useDeletionReceipt } from './deletion.queries';
import { NoteLayoutControls } from './note-layout-controls';
import { NoteOpenError, NoteOpening, useListedNote } from './opening';
import { NoteStart } from './start';
import { creationFlow } from './start.queries';
import { NoteReadError } from './status';
import { NoteWorkbench } from './workbench';
import { WorkspaceHeader } from './workspace-header';

/** Keeps the starter and active notebook under the same context-panel owner. */
export function NoteWorkspace({ id }: { id?: NoteId }) {
  return (
    <WorkspaceCard.Provider>
      {id ? (
        <NoteBody key={String(id)} id={id} />
      ) : (
        <NoteUploadRedirect>
          <NoteStart />
        </NoteUploadRedirect>
      )}
    </WorkspaceCard.Provider>
  );
}

function NoteUploadRedirect({ project, children }: { project?: ProjectId; children: ReactNode }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const search = useSearch({ from: '__root__' });
  const help = () =>
    toastManager.add({
      id: 'note-material-upload',
      title: t('NoteUploadFromMaterials'),
      type: 'info',
      actionProps: {
        children: t('UploadedMaterials'),
        onClick: () =>
          void navigate({
            to: '/uploads',
            search: { project: project ? String(project) : search.project }
          })
      }
    });
  const onDrop = (event: DragEvent) => {
    if (!event.dataTransfer.files.length) return;

    event.preventDefault();
    help();
  };
  const onPaste = (event: ClipboardEvent) => {
    if (!event.clipboardData.files.length) return;

    if (!event.clipboardData.getData('text/plain')) event.preventDefault();

    help();
  };

  return (
    <WorkspaceSurface.Container
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) event.preventDefault();
      }}
      onDrop={onDrop}
      onPaste={onPaste}
    >
      {children}
    </WorkspaceSurface.Container>
  );
}

/** Combines authoritative note and deletion reads before allowing edits. */
function useNoteWorkspace(id: NoteId) {
  const state = useQuery(orpc.notes.get.queryOptions({ input: { id: id } }));
  const search = useSearch({ from: '__root__' });
  const requested = searchProjectId(search.project);
  const requestedSubject = useListedSubject(requested);
  const project = state.data
    ? preferredProject(state.data.projectIds, search.project)
    : requestedSubject?.id;
  const owner = useListedSubject(project);
  const listed = useListedNote(id, project);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const attempt = useLocalCell(deletionAttempt(id));
  const deletePending = attempt.pending;
  const deletion = useDeletionReceipt(id, true);
  const completed = deletion.data?.status === 'completed';

  useCompletedDeletion(completed, project);
  const live = deletion.isSuccess && deletion.data === null;
  const editable = !!state.data && !state.isError && live && !deletePending && !attempt.started;

  useEffect(() => {
    if (state.isSuccess) {
      const created = creationFlow.get();

      if (created?.id === id) creationFlow.set({});
    }
  }, [id, state.isSuccess]);

  return {
    state,
    owner,
    project,
    listed,
    deleteDialogOpen,
    setDeleteDialogOpen,
    deletion,
    editable,
    completed
  };
}

/** Keeps deletion ownership mounted while replacing completed notebooks with the starter. */
function NoteBody({ id }: { id: NoteId }) {
  const {
    state,
    owner,
    project,
    listed,
    deleteDialogOpen,
    setDeleteDialogOpen,
    deletion,
    editable,
    completed
  } = useNoteWorkspace(id);
  const title = state.data?.title ?? listed?.title;

  return (
    <NoteUploadRedirect project={project}>
      <NoteDeleteDialog id={id} open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen} />
      {completed ? (
        <NoteStart />
      ) : (
        <WorkspaceSurface.Root variant="desk">
          <WorkspaceHeader owner={owner} title={title}>
            {editable && <NoteLayoutControls id={id} />}
          </WorkspaceHeader>
          {deletion.data && <NoteDeletion id={id} />}
          <NoteFeedback
            id={id}
            project={project}
            state={state}
            deletion={deletion}
            title={title}
            savedAt={listed?.updatedAt}
          />
          {editable && state.data && (
            <NoteWorkbench
              id={id}
              projectId={project}
              title={state.data.title}
              onDelete={() => setDeleteDialogOpen(true)}
            />
          )}
        </WorkspaceSurface.Root>
      )}
    </NoteUploadRedirect>
  );
}

/** Refreshes navigation hints and leaves the deleted URL without losing its subject scope. */
function useCompletedDeletion(completed: boolean, project: ProjectId | undefined) {
  const navigate = useNavigate();
  const search = useSearch({ from: '__root__' });

  useEffect(() => {
    if (!completed) return;

    const subject = project ? String(project) : search.project;

    void navigate({ to: '/notes', search: subject ? { project: subject } : {}, replace: true });
  }, [completed, navigate, project, search.project]);
}

/** Presents independent note and deletion read failures without exposing editable content. */
function NoteFeedback({
  id,
  project,
  state,
  deletion,
  title,
  savedAt
}: Pick<ReturnType<typeof useNoteWorkspace>, 'state' | 'deletion' | 'project'> & {
  id: NoteId;
  title?: string;
  savedAt?: bigint;
}) {
  return (
    <>
      {(state.isPending || (deletion.isPending && !state.error)) && <NoteOpening title={title} />}
      {deletion.error && (
        <NoteReadError error={deletion.error} retry={() => void deletion.refetch()} />
      )}
      {state.error && (
        <NoteOpenError
          id={id}
          project={project}
          title={title}
          savedAt={savedAt}
          onRetry={() => void state.refetch()}
        />
      )}
    </>
  );
}
