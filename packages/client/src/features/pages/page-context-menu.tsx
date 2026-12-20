import {
  ArchiveIcon,
  RestoreArchiveIcon,
  OpenIcon,
  HistoryIcon,
  AskAiIcon,
  RenameIcon,
  DeleteIcon
} from '@study/icons';
import type { ProjectId, PageSummary } from '@study/server/api';
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuPopup,
  ContextMenuItem,
  ContextMenuSeparator,
  Dialog,
  DialogPopup,
  DialogHeading,
  Loading
} from '@study/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import type { ReactElement } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { appUrl, deferContextMenu } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { projectSearch } from '#client/lib/navigation/search-project.ts';

import { ContentReadError } from '../document-presentation';
import { CopySubmenu, PageMetadataDialog } from '../note-workspace';
import { PageAiDialog } from './page-ai-dialog';
import { PageDeletionDialog } from './retirement';

type Action = 'metadata' | 'ai' | 'delete';

/** One menu for page links in the sidebar and the overview. */
export function PageContextMenu({
  page,
  project,
  children
}: {
  page: PageSummary;
  project?: ProjectId;
  children: ReactElement;
}) {
  const { t } = useI18n();
  const [action, setAction] = useState<Action>();
  const archive = useMutation(orpc.pages.archive.mutationOptions());
  const search = projectSearch(project);
  const router = useRouter();

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger render={children} onContextMenu={deferContextMenu} />
        <ContextMenuPopup>
          <ContextMenuItem
            render={
              <Link
                to="/practice/study-notes/$pageId"
                params={{ pageId: String(page.id) }}
                search={search}
              />
            }
          >
            <OpenIcon aria-hidden="true" />
            {t('PageOpen')}
          </ContextMenuItem>
          <ContextMenuItem onClick={() => setAction('metadata')}>
            <RenameIcon aria-hidden="true" />
            {t('PageRename')}
          </ContextMenuItem>
          <ContextMenuItem disabled={!page.headVersionId} onClick={() => setAction('ai')}>
            <AskAiIcon aria-hidden="true" />
            {t('PageAskAI')}
          </ContextMenuItem>
          <ContextMenuItem
            disabled={!page.headVersionId}
            render={
              <Link
                to="/practice/study-notes/$pageId"
                params={{ pageId: String(page.id) }}
                search={{ ...search, pageVersion: page.headVersionId?.toString() }}
              />
            }
          >
            <HistoryIcon aria-hidden="true" />
            {t('ReaderHistory')}
          </ContextMenuItem>
          <CopySubmenu
            choices={[
              {
                label: 'CopyLink',
                value: appUrl(
                  router.buildLocation({
                    to: '/practice/study-notes/$pageId',
                    params: { pageId: String(page.id) },
                    search
                  }).href
                )
              },
              { label: 'CopyTitle', value: page.title }
            ]}
          />
          <ContextMenuItem
            disabled={archive.isPending}
            onClick={() => archive.mutate({ id: page.id, archived: page.archivedAt === null })}
          >
            {page.archivedAt === null ? (
              <ArchiveIcon aria-hidden="true" />
            ) : (
              <RestoreArchiveIcon aria-hidden="true" />
            )}
            {t(page.archivedAt === null ? 'PagesArchive' : 'PagesUnarchive')}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onClick={() => setAction('delete')}>
            <DeleteIcon aria-hidden="true" />
            {t('PageDeleteAction')}
          </ContextMenuItem>
        </ContextMenuPopup>
      </ContextMenu>
      {archive.error && <ContentReadError error={archive.error} />}
      {action && (
        <PageActionDialog
          id={page.id}
          action={action}
          project={project}
          onClose={() => setAction(undefined)}
        />
      )}
    </>
  );
}

function PageActionDialog({
  id,
  action,
  project,
  onClose
}: {
  id: PageSummary['id'];
  action: Action;
  project?: ProjectId;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const state = useQuery(orpc.pages.get.queryOptions({ input: { id } }));

  if (!state.data || state.error)
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <DialogPopup closeLabel={t('Close')}>
          <DialogHeading title={<> {t('PageEditing')} </>} />
          {state.error ? (
            <ContentReadError error={state.error} retry={() => void state.refetch()} />
          ) : (
            <Loading label={t('LoadingStudy')} />
          )}
        </DialogPopup>
      </Dialog>
    );

  if (action === 'metadata')
    return (
      <PageMetadataDialog
        page={state.data}
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      />
    );

  if (action === 'delete') return <PageDeletionDialog page={state.data} onClose={onClose} />;

  return <PageAiDialog page={state.data} project={project} onClose={onClose} />;
}
