import type { NoteId, ProjectId } from '@study/server/api';
import {
  Button,
  Loading,
  NoteStarter,
  StatusMessage,
  WorkspaceSurface,
  WritingSurface,
  WorkspaceDeskSurface as Desk
} from '@study/ui';
import type { RichNoteEditorHandle } from '@study/ui';
import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { useListedSubject } from '#client/features/subjects/index.ts';
import { DictationSubmissionScope, useDictationSubmission } from '#client/features/voice/index.ts';
import { orpc, queryClient, toStudyError } from '#client/lib/api/index.ts';
import { CursorWindowActions } from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';
import { useLocalCell } from '#client/lib/local-state.ts';
import { searchProjectId } from '#client/lib/navigation/search-project.ts';

import { starterTransfer } from './body-autosave.queries';
import { deletionReceiptOptions } from './deletion.queries';
import { NoteEditor } from './note-editor';
import { useNoteList } from './note-reads';
import { useSourceInsertAction } from './source-insert-action';
import {
  startDraftKey,
  startDraft,
  openStartDraft,
  dismissStartDraft
} from './start-drafts.queries';
import { StartSourcesPanel, StartSourcesToggle } from './start-sources';
import { closedSources, startSources } from './start-sources.queries';
import { creationFlow } from './start.queries';
import { NoteError, NoteReadError } from './status';
import { openWorkbench, useNoteAppearance } from './workbench.queries';
import { WorkspaceHeader } from './workspace-header';

type StartInput = { project?: ProjectId; draftKey: string; text: string };

/** One unsent starter draft is cached independently for each subject. */
function useStartDraft(project: string | undefined) {
  const draftKey = startDraftKey(project);

  useEffect(() => {
    openStartDraft(project);
  }, [project]);
  const draft = { data: useLocalCell(startDraft(draftKey)) };

  return { draftKey, draft };
}

function useStarterNavigation(
  scope: string | undefined,
  submission: ReturnType<typeof useDictationSubmission>,
  writing: RefObject<RichNoteEditorHandle | null>
) {
  const navigate = useNavigate();
  const router = useRouter();
  const deferred = useRef<{ id: NoteId; scope: string | null } | undefined>(undefined);
  const [navigationError, setNavigationError] = useState<unknown>();

  async function select(id: NoteId, project = scope ?? null) {
    creationFlow.set({ id, scope: project, pending: true });

    if (startSources.get().open) openWorkbench(id, { kind: 'sources' });

    try {
      await navigate({
        to: '/notes/$noteId',
        params: { noteId: id },
        search: project ? { project } : {},
        // The starter becomes the note in place; a page crossfade would flash the same text.
        viewTransition: false
      });
      dismissStartDraft(project ?? undefined);
      startSources.set(closedSources);
      creationFlow.set({});
      setNavigationError(undefined);
    } catch (error) {
      creationFlow.set({ id, scope: project });
      setNavigationError(error);
    }
  }

  const selectDeferred = useEffectEvent(select);

  useEffect(() => {
    if (submission.blocked || !deferred.current) return;

    const pending = deferred.current;

    deferred.current = undefined;

    if (pending.scope === (scope ?? null)) void selectDeferred(pending.id, pending.scope);
  }, [scope, submission.blocked]);

  async function openCreated(id: NoteId, input: StartInput) {
    const project = input.project ? String(input.project) : undefined;
    const flow = { id, scope: project ?? null };
    const isActive = () => {
      const { pathname, search } = router.state.location;

      return /^\/notes\/?$/.test(pathname) && search.project === project;
    };
    const transfer = () =>
      starterTransfer(id).set({
        submitted: input.text,
        text: startDraft(input.draftKey).get(),
        snapshot: isActive() ? writing.current?.snapshot?.() : undefined
      });

    transfer();

    if (isActive() && !submission.isBlocked()) {
      creationFlow.set({ ...flow, pending: true });
      await preloadNote(id);
      // A menu, dialog or accent opened meanwhile finishes in the editor it began in.
      await writing.current?.settled?.();
      transfer();
    }

    if (!isActive()) {
      creationFlow.set({});
      dismissStartDraft(project);
    } else if (submission.isBlocked()) {
      deferred.current = flow;
      creationFlow.set(flow);
    } else {
      await select(id, project ?? null);
    }
  }

  return { navigationError, openCreated, select };
}

/** Reads the note page needs before it can show the editor, so the starter turns into it without a loading frame. */
async function preloadNote(id: NoteId) {
  await Promise.all([
    queryClient.ensureQueryData(orpc.notes.get.queryOptions({ input: { id } })),
    queryClient.ensureQueryData(orpc.notes.body.queryOptions({ input: { noteId: id } })),
    queryClient.ensureQueryData(deletionReceiptOptions(id))
  ]).catch(() => {});
}

/** Keeps one creation attempt in flight and hands subsequent typing to the new note. */
function useNoteStart() {
  const search = useSearch({ from: '__root__' });
  const project = searchProjectId(search.project);
  const state = useNoteList(project);
  const { draftKey, draft } = useStartDraft(search.project);
  const flow = { data: useLocalCell(creationFlow) };
  const [reviewed, setReviewed] = useState(false);
  const submission = useDictationSubmission();
  const sources = useLocalCell(startSources);
  const writing = useRef<RichNoteEditorHandle>(null);
  const { navigationError, openCreated, select } = useStarterNavigation(
    search.project,
    submission,
    writing
  );

  const create = useMutation({
    mutationFn: async (input: StartInput) => {
      setReviewed(false);

      try {
        // The writing draft becomes the initial version of the notebook body.
        const created = await orpc.notes.createUntitledNote.call({
          project: input.project,
          initialMessage: { text: input.text, notebookBody: true }
        });

        await openCreated(created.id, input);

        return created;
      } catch (error) {
        if (toStudyError(error).kind === 'invalid_input') creationFlow.set({});

        throw error;
      } finally {
        creationFlow.update((previous) => ({ ...previous, pending: false }));
      }
    }
  });

  function beginNote() {
    const current = creationFlow.get();

    if (current.id || current.uncertain || current.pending || submission.isBlocked()) return;

    creationFlow.set({ uncertain: true, pending: true });
    const text = startDraft(draftKey).get();

    if (!text.trim()) {
      creationFlow.set({});

      return;
    }

    create.mutate({ project, draftKey, text });
  }

  const blocked = !!flow.data.id || !!flow.data.uncertain || !!create.error;
  const onIdle = useEffectEvent(beginNote);

  useEffect(() => {
    if (!draft.data.trim() || blocked || submission.blocked) return;

    const timer = window.setTimeout(onIdle, 650);

    return () => window.clearTimeout(timer);
  }, [draft.data, draftKey, blocked, submission.blocked]);

  const written = !!draft.data.trim();

  // Someone who writes without pausing still gets a saved note.
  useEffect(() => {
    if (!written || blocked || submission.blocked) return;

    const timer = window.setTimeout(onIdle, 2000);

    return () => window.clearTimeout(timer);
  }, [written, draftKey, blocked, submission.blocked]);

  return {
    search,
    project,
    state,
    draftKey,
    draft,
    flow,
    navigationError,
    reviewed,
    setReviewed,
    create,
    writing,
    submission,
    sources,
    select
  };
}

type StartView = ReturnType<typeof useNoteStart>;

/** Uses the regular notebook shell while its first capture remains a local draft. */

export function NoteStart() {
  const { t } = useI18n();
  const view = useNoteStart();
  const { state, flow } = view;
  const owner = useListedSubject(view.project);
  const appearance = useNoteAppearance();
  const insertActions = useSourceInsertAction(() =>
    startSources.set({ ...closedSources, open: true })
  );

  if (state.isError && !flow.data.uncertain && !flow.data.id) {
    return <NoteReadError error={state.error} retry={() => void state.refetch()} layout="page" />;
  }

  return (
    <WorkspaceSurface.Root variant="desk">
      <WorkspaceHeader owner={owner} title={t('NewNote')}>
        <StartSourcesToggle sources={view.sources} onChange={startSources.set} />
      </WorkspaceHeader>
      <Desk.Root
        open={view.sources.open}
        expanded={view.sources.expanded}
        dock={appearance.noteEditorDock}
        contentWidth={appearance.noteWidth}
      >
        <Desk.Notebook>
          <Desk.ScrollArea>
            <Desk.NotebookLayout>
              <Desk.Board>
                <Desk.BoardBody>
                  <WritingSurface
                    heading={<h1>{t('NewNote')}</h1>}
                    status={flow.data.pending ? t('NoteAutosaving') : undefined}
                  >
                    <CreationRecovery view={view} />
                    <CreationStatus view={view} />
                    <DictationSubmissionScope value={view.submission.scope}>
                      <NoteEditor
                        ref={view.writing}
                        insertActions={insertActions}
                        key={view.draftKey}
                        targetKey={view.draftKey}
                        label={t('NoteCompose')}
                        value={view.draft.data}
                        onChange={(text) => {
                          startDraft(view.draftKey).set(text);
                          const { id, scope } = flow.data;

                          if (id && scope === (view.search.project ?? null))
                            starterTransfer(id).update(
                              (pending) =>
                                pending && {
                                  ...pending,
                                  text,
                                  snapshot: view.writing.current?.snapshot?.()
                                }
                            );
                        }}
                        variant="writing"
                      />
                    </DictationSubmissionScope>
                  </WritingSurface>
                </Desk.BoardBody>
              </Desk.Board>
            </Desk.NotebookLayout>
          </Desk.ScrollArea>
          <Desk.NavigationHost />
        </Desk.Notebook>
        <StartSourcesPanel
          project={view.project}
          sources={view.sources}
          onChange={startSources.set}
          onQuote={(quote) => view.writing.current?.insertQuote?.(quote)}
        />
      </Desk.Root>
    </WorkspaceSurface.Root>
  );
}

/** Navigation failures retain the known created note for a safe retry. */

function CreationStatus({ view }: { view: StartView }) {
  const { t } = useI18n();
  const { flow, select, navigationError, create } = view;

  if (flow.data.pending || view.submission.blocked) return null;

  const id = flow.data.id;

  if (id)
    return (
      <NoteStarter.Feedback>
        {!!navigationError && <NoteError error={navigationError} />}
        <Button variant="outline" onClick={() => void select(id, flow.data.scope)}>
          {t('NoteOpenCreated')}
        </Button>
      </NoteStarter.Feedback>
    );

  if (!create.error) return null;

  return (
    <NoteStarter.Feedback>
      <NoteError error={create.error} />
      {!flow.data.uncertain && (
        <Button variant="outline" onClick={() => create.reset()}>
          {t('NoteRetrySave')}
        </Button>
      )}
    </NoteStarter.Feedback>
  );
}

/** An uncertain creation can be cleared only after a successful note-list review. */

function CreationRecovery({ view }: { view: StartView }) {
  const { t } = useI18n();
  const { flow, state, reviewed, setReviewed, create } = view;

  return (
    <>
      {flow.data.uncertain && !flow.data.pending && (
        <NoteStarter.Recovery aria-label={t('NoteRecent')}>
          <StatusMessage>{t('NoteCreationUncertain')}</StatusMessage>
          <NoteStarter.Actions>
            <Button
              variant="outline"
              disabled={state.isFetching}
              onClick={async () => {
                try {
                  await orpc.notes.list.call({
                    project: view.project,
                    limit: 30
                  });
                  state.refetch();
                  setReviewed(true);
                } catch {
                  setReviewed(false);
                }
              }}
            >
              {t('LibraryRefresh')}
            </Button>
            {reviewed && (
              <Button
                onClick={() => {
                  creationFlow.set({});
                  create.reset();
                  setReviewed(false);
                }}
              >
                {t('NoteCreationReviewed')}
              </Button>
            )}
          </NoteStarter.Actions>

          <CreationReviewList view={view} />
          <CursorWindowActions
            hasPrevious={state.pagination.hasPrevious}
            previous={state.pagination.previous}
            hasMore={state.hasNextPage}
            more={state.fetchNextPage}
            pending={state.isFetching}
          />
        </NoteStarter.Recovery>
      )}
    </>
  );
}

function CreationReviewList({ view }: { view: StartView }) {
  const { t, date } = useI18n();
  const { state, search } = view;
  const items = state.data?.items ?? [];

  return (
    <>
      {' '}
      {state.isPending && <Loading label={t('LoadingStudy')} />}
      {state.error && <NoteReadError error={state.error} retry={() => void state.refetch()} />}
      {state.isSuccess && items.length === 0 && <p>{t('NoteListEmpty')}</p>}
      <NoteStarter.Notes>
        {items.map((item) => (
          <li key={String(item.id)}>
            <Link
              to="/notes/$noteId"
              params={{ noteId: item.id }}
              search={search.project ? { project: search.project } : {}}
            >
              <span>{item.title || t('NoteUntitled')}</span>
              <time>{date(item.updatedAt)}</time>
            </Link>
          </li>
        ))}
      </NoteStarter.Notes>
    </>
  );
}
