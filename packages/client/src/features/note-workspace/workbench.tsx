import { BackIcon } from '@study/icons';
import type { NoteId, PageId, ProjectId } from '@study/server/api';
import { Notebook, WorkspaceDeskSurface as Desk, RichNoteSummary } from '@study/ui';
import type { RichNoteEditorHandle, RichNoteQuote } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { CursorWindowActions } from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

import { NoteAssistantPanel } from '../assistant';
import { NoteSourcesPanel } from '../source-library';
import { History } from './history';
import { NotePagePanel } from './note-page-panel';
import { useLinkedPages } from './note-page.queries';
import { useThreadPage } from './note-reads';
import { NotebookBody } from './notebook-body';
import { NotebookOutline } from './notebook-outline';
import { PagePanel } from './page-panel';
import { NoteReadError } from './status';
import { useWorkbench, workbenchIdentity } from './workbench.queries';
import type { WorkbenchTarget } from './workbench.queries';
import { WorkspaceContext } from './workspace-context';

function TabLabel({ target }: { target: WorkbenchTarget }) {
  const { t } = useI18n();

  if (target.kind === 'assistant') return t('NoteAssistant');

  if (target.kind === 'sources') return t('NoteSourcesTitle');

  if (target.kind === 'page') return <PageTab target={target} />;

  const text =
    target.kind === 'new'
      ? (target.text ?? '')
      : (target.message.versions.find((version) => version.id === target.message.activeVersionId)
          ?.text ?? '');

  return <RichNoteSummary value={text} fallback={t('NoteNewPage')} />;
}

function PageTab({ target }: { target: Extract<WorkbenchTarget, { kind: 'page' }> }) {
  const material = useQuery(orpc.pages.get.queryOptions({ input: { id: target.pageId } }));

  return material.data?.title ?? target.title;
}

function HistoryBoard({
  id,
  model,
  active,
  pages,
  thread,
  onOpenPage,
  onBack
}: {
  id: NoteId;
  model: ReturnType<typeof useWorkbench>;
  active: WorkbenchTarget | undefined;
  pages: ReturnType<typeof useLinkedPages>;
  thread: ReturnType<typeof useThreadPage>;
  onOpenPage: (material: { id: PageId; title: string }) => void;
  onBack: () => void;
}) {
  const { t } = useI18n();

  return (
    <>
      {pages.error && <NoteReadError error={pages.error} retry={() => void pages.refetch()} />}
      <History
        id={id}
        state={thread}
        pages={pages.data?.items}
        onOpenPage={onOpenPage}
        activeAuthoredPage={
          model.visible && active?.kind === 'page' ? String(active.pageId) : undefined
        }
        activePage={model.visible ? model.active : undefined}
        onOpen={(message) => model.open({ kind: 'message', message })}
        lead={
          <Notebook.HistoryBack size="xs" variant="ghost-muted" onClick={onBack}>
            <BackIcon size={14} aria-hidden="true" />
            {t('NoteBackToEditor')}
          </Notebook.HistoryBack>
        }
      />
      <CursorWindowActions
        hasPrevious={pages.pagination.hasPrevious}
        previous={pages.pagination.previous}
        hasMore={pages.data?.nextCursor != null}
        more={() => pages.pagination.more(pages.data?.nextCursor)}
        pending={pages.isFetching}
      />
    </>
  );
}

/** Keeps quick note and document work side by side, with one full-screen editor on narrow displays. */
export function NoteWorkbench({
  id,
  projectId,
  title,
  onDelete
}: {
  id: NoteId;
  projectId?: ProjectId;
  title: string;
  onDelete: () => void;
}) {
  const model = useWorkbench(id);
  const { noteWidth } = model.appearance;
  const [history, setHistory] = useState(false);
  const pages = useLinkedPages(id);
  const thread = useThreadPage(id);
  const body = useRef<HTMLDivElement>(null);
  const editor = useRef<RichNoteEditorHandle>(null);
  const active = model.tabs.find((tab) => workbenchIdentity(tab) === model.active);
  const openPage = (material: { id: PageId; title: string }) =>
    model.open({ kind: 'page', pageId: material.id, title: material.title });

  return (
    <Desk.Root
      open={model.visible && !!active}
      expanded={model.expanded}
      dock={model.dock}
      cardOpen={model.cardVisible}
      contentWidth={noteWidth}
    >
      <Desk.Notebook>
        <Desk.ScrollArea>
          <Desk.NotebookLayout>
            <Desk.Board>
              <Desk.BoardBody ref={body}>
                {history ? (
                  <HistoryBoard
                    id={id}
                    model={model}
                    active={active}
                    pages={pages}
                    thread={thread}
                    onOpenPage={openPage}
                    onBack={() => setHistory(false)}
                  />
                ) : (
                  <NotebookBody
                    id={id}
                    title={title}
                    editor={editor}
                    onOpenSources={() => model.open({ kind: 'sources' })}
                  />
                )}
              </Desk.BoardBody>
            </Desk.Board>
            <WorkspaceContext
              id={id}
              projectId={projectId}
              history={history}
              outline={
                <NotebookOutline
                  id={id}
                  thread={thread}
                  pages={pages}
                  onNavigate={model.hideCard}
                />
              }
              pages={pages.data?.items ?? []}
              body={body}
              hidden={!model.cardVisible}
              onDismiss={model.hideCard}
              onHistory={() => {
                setHistory(true);
                model.hideCard();
              }}
              onOpenPage={openPage}
              onDelete={onDelete}
            />
          </Desk.NotebookLayout>
        </Desk.ScrollArea>
        <Desk.NavigationHost />
      </Desk.Notebook>

      <EditorPanel
        id={id}
        projectId={projectId}
        model={model}
        active={active}
        onQuote={history ? undefined : (quote) => editor.current?.insertQuote?.(quote)}
      />
    </Desk.Root>
  );
}

function EditorPanel({
  id,
  projectId,
  model,
  active,
  onQuote
}: {
  id: NoteId;
  projectId?: ProjectId;
  onQuote?: (quote: RichNoteQuote) => void;
  model: ReturnType<typeof useWorkbench>;
  active: WorkbenchTarget | undefined;
}) {
  const { t } = useI18n();

  if (!model.visible || !active) return null;

  return (
    <Desk.Panel
      active={workbenchIdentity(active)}
      tabs={model.tabs.map((target) => ({
        id: workbenchIdentity(target),
        label: <TabLabel target={target} />,
        closeLabel: t('NoteClosePage')
      }))}
      onSelect={model.select}
      onClose={model.close}
      onHide={model.hide}
      onExpand={model.expand}
      expanded={model.expanded}
      expandLabel={t(model.expanded ? 'NoteRestoreEditor' : 'NoteExpandEditor')}
      closeLabel={t('NotePageTabs')}
      hideLabel={t('NoteBackToBoard')}
    >
      {active.kind === 'assistant' ? (
        <NoteAssistantPanel key={String(id)} noteId={id} />
      ) : active.kind === 'sources' ? (
        <NoteSourcesPanel project={projectId} onQuote={onQuote} />
      ) : active.kind === 'page' ? (
        <NotePagePanel key={workbenchIdentity(active)} pageId={active.pageId} />
      ) : (
        <PagePanel key={workbenchIdentity(active)} id={id} target={active} />
      )}
    </Desk.Panel>
  );
}
