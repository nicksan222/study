import { BookIcon, PageIcon } from '@study/icons';
import type { NoteId, PageSummary } from '@study/server/api';
import {
  ChatEntryLabel,
  ContextMenuItem,
  ContextMenuSeparator,
  WorkspaceAttachments,
  WorkspaceDeskSurface as Desk
} from '@study/ui';
import { Link, useRouter } from '@tanstack/react-router';

import { appUrl } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { PageNotebookDeletion } from '../document-editing';
import { ArchiveMenuItem } from './archive-menu-item';
import { CopySubmenu } from './copy-submenu';
import { ItemContextMenu } from './item-context-menu';
import { ItemDeletionMenu } from './item-deletion-menu';

export function NotePageCard({
  page,
  noteId,
  onOpen,
  active,
  compact = false
}: {
  page: PageSummary;
  noteId?: NoteId;
  onOpen: (page: PageSummary) => void;
  active: boolean;
  compact?: boolean;
}) {
  const { t } = useI18n();

  return (
    <PageNotebookDeletion
      page={page}
      renderActions={(actions) => (
        <ItemContextMenu
          label={t('NoteOpenPage')}
          actions={
            <>
              <StudyNotesActions page={page} />
              {noteId && <ArchiveMenuItem noteId={noteId} target={{ kind: 'page', id: page.id }} />}
              <ItemDeletionMenu {...actions} />
            </>
          }
          dialogOpen={actions.open}
          target={
            <button type="button" aria-label={t('NoteOpenPage')} onClick={() => onOpen(page)} />
          }
        >
          {compact ? (
            <WorkspaceAttachments.Item
              render={
                <button type="button" aria-label={t('NoteOpenPage')} onClick={() => onOpen(page)} />
              }
              title={page.title}
              label={page.title}
              meta={page.description ?? t('SourcePage')}
              icon={<PageIcon aria-hidden="true" />}
              tone="blue"
            />
          ) : (
            <>
              <ChatEntryLabel>{t('NoteEntryPage')}</ChatEntryLabel>
              <Desk.PageCard
                title={page.title}
                openLabel={t('NoteOpenPage')}
                preview={page.description}
                active={active}
                onOpen={() => onOpen(page)}
              />
            </>
          )}
        </ItemContextMenu>
      )}
    />
  );
}

/** Links the page to its study-notes reader; mounted only while the menu is open. */
function StudyNotesActions({ page }: { page: PageSummary }) {
  const { t } = useI18n();
  const router = useRouter();
  const location = {
    to: '/practice/study-notes/$pageId',
    params: { pageId: String(page.id) }
  } as const;

  return (
    <>
      <ContextMenuItem render={<Link {...location} />}>
        <BookIcon aria-hidden="true" />
        {t('ContextNoteOpenInStudyNotes')}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <CopySubmenu
        choices={[
          { label: 'CopyLink', value: appUrl(router.buildLocation(location).href) },
          { label: 'CopyTitle', value: page.title }
        ]}
      />
    </>
  );
}
