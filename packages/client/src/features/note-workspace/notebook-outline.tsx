import { AnswerQuestionIcon, ComposeIcon, CompassIcon, PageIcon, ReplyIcon } from '@study/icons';
import type { ChatMessage, NoteId } from '@study/server/api';
import {
  Button,
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuTrigger,
  Loading,
  WorkspaceAttachments,
  WorkspaceCard,
  RichNoteSummary
} from '@study/ui';
import { useLayoutEffect, useState } from 'react';

import { deferContextMenu } from '#client/lib/context-menu.ts';
import { CursorWindowActions } from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';
import { useNotebookPhoneLayout } from '#client/lib/viewport.ts';

import { CopySubmenu } from './copy-submenu';
import type { useLinkedPages } from './note-page.queries';
import type { useThreadPage } from './note-reads';
import { jumpToNotebookTarget, notebookMessages, notebookTargetId } from './notebook-index';
import { messageFallbackKey, messageSectionTitle } from './section-title';
import { NoteReadError } from './status';

/** Lists the loaded notebook entries; linked pages are listed by the card's linked materials. */
export function NotebookOutline({
  id,
  thread,
  pages,
  onNavigate
}: {
  id: NoteId;
  onNavigate?: () => void;
  thread: ReturnType<typeof useThreadPage>;
  pages: ReturnType<typeof useLinkedPages>;
}) {
  const { t } = useI18n();
  const [active, setActive] = useState<string>();
  const [navigation, setNavigation] = useState<{ target: string }>();
  const phone = useNotebookPhoneLayout();

  useLayoutEffect(() => {
    if (navigation) jumpToNotebookTarget(navigation.target);
  }, [navigation]);
  const messages = notebookMessages(id, thread.data?.items ?? []);

  return (
    <WorkspaceAttachments.Outline aria-label={t('NoteOutline')}>
      <WorkspaceCard.SectionHeading>{t('NoteOutline')}</WorkspaceCard.SectionHeading>
      <OutlineScope thread={thread} />
      <WorkspaceAttachments.OutlineList>
        {messages.map((message) => {
          const target = notebookTargetId(id, 'message', message.id);
          const go = () => {
            setActive(target);

            if (phone) onNavigate?.();

            setNavigation({ target });
          };

          return (
            <ContextMenu key={target}>
              <ContextMenuTrigger render={<li />} onContextMenu={deferContextMenu}>
                <WorkspaceAttachments.OutlineItem
                  icon={<OutlineIcon message={message} />}
                  aria-current={active === target ? 'location' : undefined}
                  onClick={go}
                >
                  <OutlineLabel message={message} />
                </WorkspaceAttachments.OutlineItem>
              </ContextMenuTrigger>
              <ContextMenuPopup>
                <ContextMenuItem onClick={go}>
                  <CompassIcon aria-hidden="true" />
                  {t('ContextNoteGoToSection')}
                </ContextMenuItem>
                <CopySubmenu
                  choices={[
                    {
                      label: 'CopyText',
                      value: message.versions.find(
                        (version) => version.id === message.activeVersionId
                      )?.text
                    }
                  ]}
                />
              </ContextMenuPopup>
            </ContextMenu>
          );
        })}
      </WorkspaceAttachments.OutlineList>
      <OutlineFeedback thread={thread} pages={pages} empty={messages.length === 0} />
    </WorkspaceAttachments.Outline>
  );
}

function OutlineIcon({ message }: { message: ChatMessage }) {
  if (message.format === 'document') return <PageIcon aria-hidden="true" />;

  if (message.role === 'assistant') return <ReplyIcon aria-hidden="true" />;

  if (message.question?.kind === 'question') return <AnswerQuestionIcon aria-hidden="true" />;

  return <ComposeIcon aria-hidden="true" />;
}

function OutlineScope({ thread }: { thread: ReturnType<typeof useThreadPage> }) {
  const { t } = useI18n();
  const partial = thread.pagination.hasPrevious || thread.hasNextPage;

  return partial ? (
    <WorkspaceAttachments.OutlineScope>{t('NoteOutlineScope')}</WorkspaceAttachments.OutlineScope>
  ) : null;
}

function OutlineLabel({ message }: { message: ChatMessage }) {
  const { t } = useI18n();
  const version = message.versions.find((item) => item.id === message.activeVersionId);

  return (
    messageSectionTitle(message) ?? (
      <RichNoteSummary value={version?.text ?? ''} fallback={t(messageFallbackKey(message))} />
    )
  );
}

function OutlineFeedback({
  thread,
  pages,
  empty
}: {
  thread: ReturnType<typeof useThreadPage>;
  pages: ReturnType<typeof useLinkedPages>;
  empty: boolean;
}) {
  const { t } = useI18n();

  return (
    <WorkspaceAttachments.OutlineFeedback>
      {(thread.isPending || pages.isPending) && <Loading label={t('LoadingStudy')} />}
      {thread.error && <NoteReadError error={thread.error} retry={() => void thread.refetch()} />}
      {pages.error && <NoteReadError error={pages.error} retry={() => void pages.refetch()} />}
      {thread.isSuccess && pages.isSuccess && empty && (
        <WorkspaceAttachments.Empty>{t('NoteOutlineEmpty')}</WorkspaceAttachments.Empty>
      )}
      <OutlineNavigation thread={thread} pages={pages} />
    </WorkspaceAttachments.OutlineFeedback>
  );
}

function OutlineNavigation({
  thread,
  pages
}: {
  thread: ReturnType<typeof useThreadPage>;
  pages: ReturnType<typeof useLinkedPages>;
}) {
  const { t } = useI18n();

  return (
    <>
      {thread.pagination.hasPrevious && (
        <Button
          variant="ghost-muted"
          size="sm"
          disabled={thread.isFetching}
          onClick={thread.pagination.previous}
        >
          {t('LibraryPrevious')}
        </Button>
      )}
      {thread.hasNextPage && (
        <Button
          variant="ghost-muted"
          size="sm"
          disabled={thread.isFetchingNextPage}
          onClick={() => void thread.fetchNextPage()}
        >
          {t('NoteEarlier')}
        </Button>
      )}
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
