import { OpenIcon, ChecklistIcon, DeleteIcon, ProjectIcon } from '@study/icons';
import type { NoteId, ProjectId } from '@study/server/api';
import {
  AiIcon,
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuPopup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuCheckboxItem,
  ContextMenuSubmenu,
  ContextMenuSubmenuPopup,
  ContextMenuSubmenuTrigger,
  toastManager
} from '@study/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import type { ReactElement } from 'react';

import {
  CopySubmenu,
  NoteDeleteDialog,
  useRegenerateNoteTitle
} from '#client/features/note-workspace/index.ts';
import { subjectListOptions } from '#client/features/subjects/subject-list.queries.ts';
import { orpc } from '#client/lib/api/index.ts';
import { appUrl, deferContextMenu, markdownLink } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { projectSearch } from '#client/lib/navigation/search-project.ts';

/** Offers note actions without activating the row's navigation link. */
export function SidebarNoteActions({
  id,
  project,
  onSelect,
  children
}: {
  id: NoteId;
  project?: string;
  onSelect?: () => void;
  children: ReactElement;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const title = useRegenerateNoteTitle(id);
  const [deleting, setDeleting] = useState(false);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const location = {
    to: '/notes/$noteId',
    params: { noteId: id },
    search: projectSearch(project)
  } as const;
  const note = useQuery({ ...orpc.notes.get.queryOptions({ input: { id } }), enabled: open });
  const link = appUrl(router.buildLocation(location).href);

  return (
    <>
      <ContextMenu onOpenChange={setOpen}>
        <ContextMenuTrigger render={children} onContextMenu={deferContextMenu} />
        <ContextMenuPopup>
          <ContextMenuItem
            onClick={() => {
              void navigate(location);
            }}
          >
            <OpenIcon aria-hidden="true" />
            {t('OpenNote')}
          </ContextMenuItem>
          <ContextMenuItem
            disabled={title.pending || title.readiness !== 'ready'}
            onClick={title.regenerate}
            title={title.readiness === 'setup' ? t('AiReadinessSetup') : undefined}
          >
            <AiIcon working={title.pending} />
            {t('RegenerateTitle')}
          </ContextMenuItem>
          <CopySubmenu
            choices={[
              { label: 'CopyLink', value: link },
              { label: 'CopyTitle', value: note.data?.title },
              {
                label: 'CopyMarkdownLink',
                value: note.data?.title && markdownLink(note.data.title, link)
              }
            ]}
          />
          <NoteSubjectsSubmenu id={id} projectIds={note.data?.projectIds} />
          {onSelect && (
            <ContextMenuItem onClick={onSelect}>
              <ChecklistIcon aria-hidden="true" />
              {t('SidebarSelectNotes')}
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onClick={() => setDeleting(true)}>
            <DeleteIcon aria-hidden="true" />
            {t('NoteDelete')}
          </ContextMenuItem>
        </ContextMenuPopup>
      </ContextMenu>
      {deleting && <NoteDeleteDialog id={id} open onOpenChange={setDeleting} />}
    </>
  );
}

/** Adds the note to a subject or removes it; a note can belong to several subjects. */
function NoteSubjectsSubmenu({
  id,
  projectIds
}: {
  id: NoteId;
  projectIds: readonly ProjectId[] | undefined;
}) {
  const { t } = useI18n();
  const subjects = useQuery(subjectListOptions());
  const onError = () =>
    toastManager.add({
      title: t('NoteActionErrorTitle'),
      description: t('NoteRequestError'),
      type: 'error'
    });
  const add = useMutation(orpc.projects.addNote.mutationOptions({ onError }));
  const remove = useMutation(orpc.projects.removeNote.mutationOptions({ onError }));
  const items = subjects.data?.items ?? [];
  const busy = add.isPending || remove.isPending;

  if (!items.length) return null;

  return (
    <ContextMenuSubmenu disabled={!projectIds}>
      <ContextMenuSubmenuTrigger disabled={!projectIds}>
        <ProjectIcon aria-hidden="true" />
        {t('ContextNoteSubjects')}
      </ContextMenuSubmenuTrigger>
      <ContextMenuSubmenuPopup aria-label={t('ContextNoteSubjects')}>
        {items.map((subject) => (
          <ContextMenuCheckboxItem
            key={String(subject.id)}
            checked={!!projectIds?.includes(subject.id)}
            disabled={busy}
            onCheckedChange={(checked: boolean) =>
              (checked ? add : remove).mutate({ projectId: subject.id, noteId: id })
            }
          >
            {subject.name}
          </ContextMenuCheckboxItem>
        ))}
      </ContextMenuSubmenuPopup>
    </ContextMenuSubmenu>
  );
}
