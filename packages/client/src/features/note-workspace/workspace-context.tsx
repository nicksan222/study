import { DeleteIcon, HistoryIcon, OpenIcon, PageIcon } from '@study/icons';
import type { NoteId, PageId, PageSummary, ProjectId } from '@study/server/api';
import { revealRichNoteHeading, richNoteHeadings, WorkspaceCard } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode, RefObject } from 'react';
import { useMemo } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useNotebookPhoneLayout } from '#client/lib/viewport.ts';

import { NotePracticeGenerationAction } from '../practice';
import { NoteContextActions } from './context-actions';
import { NotePendingWork } from './note-pending-work';

/** Presents note actions, the note's outline, linked materials, and background work. */
export function WorkspaceContext({
  id,
  projectId,
  history,
  outline,
  pages,
  body,
  hidden,
  onDismiss,
  onHistory,
  onOpenPage,
  onDelete
}: {
  id: NoteId;
  projectId?: ProjectId;
  history: boolean;
  outline?: ReactNode;
  pages: readonly PageSummary[];
  body: RefObject<HTMLElement | null>;
  hidden?: boolean;
  onDismiss?: () => void;
  onHistory: () => void;
  onOpenPage: (page: { id: PageId; title: string }) => void;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  const saved = useQuery(orpc.notes.body.queryOptions({ input: { noteId: id } }));
  const text = saved.data?.text ?? '';
  const started = text.trim() !== '' || pages.length > 0;

  return (
    <WorkspaceCard.Root
      aria-label={t('NoteContextPanel')}
      variant="context"
      hidden={hidden}
      onDismiss={onDismiss}
    >
      <WorkspaceCard.SheetHeader
        title={t('NoteDetails')}
        closeLabel={t('Close')}
        onClose={onDismiss}
      />
      <WorkspaceCard.Content>
        <NoteContextActions
          id={id}
          generate={
            started && projectId !== undefined ? (
              <NotePracticeGenerationAction projectId={projectId} />
            ) : undefined
          }
          history={
            <WorkspaceCard.Item onClick={onHistory}>
              <HistoryIcon aria-hidden="true" />
              <span>{t('NoteHistory')}</span>
              <OpenIcon aria-hidden="true" />
            </WorkspaceCard.Item>
          }
        />
        {history ? outline : <BodyOutline text={text} body={body} onNavigate={onDismiss} />}
        <LinkedMaterials pages={pages} onOpen={onOpenPage} />
        <NotePendingWork key={String(id)} id={id} />
        <WorkspaceCard.Footer>
          <WorkspaceCard.Item onClick={onDelete}>
            <DeleteIcon aria-hidden="true" />
            <span>{t('DeleteNote')}</span>
          </WorkspaceCard.Item>
        </WorkspaceCard.Footer>
      </WorkspaceCard.Content>
    </WorkspaceCard.Root>
  );
}

function BodyOutline({
  text,
  body,
  onNavigate
}: {
  text: string;
  body: RefObject<HTMLElement | null>;
  onNavigate?: () => void;
}) {
  const { t } = useI18n();
  const phone = useNotebookPhoneLayout();
  const headings = useMemo(() => {
    const seen = new Map<string, number>();

    return richNoteHeadings(text).map((title) => {
      const repeat = seen.get(title) ?? 0;

      seen.set(title, repeat + 1);

      return { title, key: `${title}\u0000${repeat}` };
    });
  }, [text]);

  if (!headings.length) return null;

  return (
    <WorkspaceCard.Section aria-label={t('NoteOutline')}>
      <WorkspaceCard.SectionHeading>{t('NoteOutline')}</WorkspaceCard.SectionHeading>
      {headings.map((heading, index) => (
        <WorkspaceCard.Item
          key={heading.key}
          onClick={() => {
            if (phone) onNavigate?.();

            revealRichNoteHeading(body.current, index);
          }}
        >
          <PageIcon aria-hidden="true" />
          <span>{heading.title}</span>
        </WorkspaceCard.Item>
      ))}
    </WorkspaceCard.Section>
  );
}

function LinkedMaterials({
  pages,
  onOpen
}: {
  pages: readonly PageSummary[];
  onOpen: (page: { id: PageId; title: string }) => void;
}) {
  const { t } = useI18n();

  if (!pages.length) return null;

  return (
    <WorkspaceCard.Section aria-label={t('NoteLinkedMaterials')}>
      <WorkspaceCard.SectionHeading>{t('NoteLinkedMaterials')}</WorkspaceCard.SectionHeading>
      {pages.map((page) => (
        <WorkspaceCard.Item key={String(page.id)} onClick={() => onOpen(page)}>
          <PageIcon aria-hidden="true" />
          <span>{page.title || t('NoteNewPage')}</span>
          <OpenIcon aria-hidden="true" />
        </WorkspaceCard.Item>
      ))}
    </WorkspaceCard.Section>
  );
}
