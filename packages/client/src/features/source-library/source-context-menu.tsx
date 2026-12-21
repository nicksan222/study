import { CopyIcon, DeleteIcon, DownloadIcon, LinkIcon, OpenIcon, RetryIcon } from '@study/icons';
import type { Source } from '@study/server/api';
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuSeparator,
  ContextMenuSubmenu,
  ContextMenuSubmenuPopup,
  ContextMenuSubmenuTrigger,
  ContextMenuTrigger,
  toastManager
} from '@study/ui';
import { useMutation } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { useRef } from 'react';
import type { ReactElement } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { appUrl, deferContextMenu, markdownLink } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { sourceLocation } from '#client/lib/navigation/source-location.ts';

import { useCopyAction } from '../document-presentation';
import { SourceDeletionDialog } from './deletion';
import { useSourceDeletion } from './deletion.queries';
import { useSourceExport } from './source-export.queries';

/**
 * One menu for a material: its sidebar row opens it, and both the row and the open reader
 * copy its link or name, download the original, retry a failed extraction, copy it into
 * Pages and delete it through the same confirmation as the reader's top bar menu.
 *
 * The trigger keeps the same tree while the material loads, so wrapping a reader never
 * remounts it; until `source` arrives the menu is disabled and the shell's menu applies.
 */
export function SourceContextMenu({
  source,
  deletable = true,
  onDeleted,
  children,
  ...actions
}: {
  source: Source | undefined;
  project?: string;
  /** Rows that link to the material offer Open; the reader itself does not. */
  openable?: boolean;
  downloadRevision?: bigint;
  retryRevision?: number;
  copyToPages?: { label: string; disabled: boolean; run: () => void };
  deletable?: boolean;
  onDeleted: () => void;
  children: ReactElement;
}) {
  const dialog = useRef(false);
  const deletion = useSourceDeletion(source?.id, onDeleted);
  const canDelete = !!source && deletable;

  return (
    <>
      <ContextMenu
        disabled={!source}
        onOpenChange={(open) => {
          if (open) dialog.current = false;
        }}
      >
        <ContextMenuTrigger render={children} onContextMenu={deferContextMenu} />
        {source && (
          <SourceMenuPopup
            {...actions}
            source={source}
            restoreFocus={() => !dialog.current}
            onDelete={
              canDelete
                ? () => {
                    dialog.current = true;
                    deletion.show();
                  }
                : undefined
            }
          />
        )}
      </ContextMenu>
      {canDelete && <SourceDeletionDialog source={source} view={deletion} />}
    </>
  );
}

function SourceMenuPopup({
  source,
  project,
  openable = false,
  downloadRevision,
  retryRevision,
  copyToPages,
  restoreFocus,
  onDelete
}: {
  source: Source;
  project?: string;
  openable?: boolean;
  downloadRevision?: bigint;
  retryRevision?: number;
  copyToPages?: { label: string; disabled: boolean; run: () => void };
  /** False once an item opened a dialog, which then owns focus. */
  restoreFocus: () => boolean;
  onDelete?: () => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const copy = useCopyAction();
  const download = useSourceExport(source.id, downloadRevision);
  const retry = useMutation(orpc.sources.requestProcessing.mutationOptions());
  const location = sourceLocation(source.id, source.origin, project);

  return (
    <ContextMenuPopup finalFocus={restoreFocus}>
      {openable && (
        <ContextMenuItem render={<Link {...location} />}>
          <OpenIcon aria-hidden="true" />
          {t('ContextMenuOpen')}
        </ContextMenuItem>
      )}
      <ContextMenuSubmenu>
        <ContextMenuSubmenuTrigger>
          <CopyIcon aria-hidden="true" />
          {t('Copy')}
        </ContextMenuSubmenuTrigger>
        <ContextMenuSubmenuPopup>
          <ContextMenuItem onClick={() => copy(appUrl(router.buildLocation(location).href))}>
            <LinkIcon aria-hidden="true" />
            {t('CopyLink')}
          </ContextMenuItem>
          <ContextMenuItem onClick={() => copy(source.name)}>
            {t('ContextMenuCopyName')}
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() =>
              copy(markdownLink(source.name, appUrl(router.buildLocation(location).href)))
            }
          >
            {t('CopyMarkdownLink')}
          </ContextMenuItem>
        </ContextMenuSubmenuPopup>
      </ContextMenuSubmenu>
      <ContextMenuItem
        disabled={download.isPending}
        onClick={() =>
          download.mutate(undefined, {
            onError: () =>
              toastManager.add({ type: 'error', title: t('ReaderOriginalUnavailable') })
          })
        }
      >
        <DownloadIcon aria-hidden="true" />
        {t('ReaderOriginal')}
      </ContextMenuItem>
      {retryRevision !== undefined && (
        <ContextMenuItem
          disabled={retry.isPending}
          onClick={() =>
            retry.mutate(
              { id: source.id, expectedRevision: retryRevision },
              {
                onError: () =>
                  toastManager.add({ type: 'error', title: t('UploadedMaterialsRetryFailed') })
              }
            )
          }
        >
          <RetryIcon aria-hidden="true" />
          {t('UploadedMaterialsRetry')}
        </ContextMenuItem>
      )}
      {copyToPages && (
        <ContextMenuItem disabled={copyToPages.disabled} onClick={copyToPages.run}>
          <CopyIcon aria-hidden="true" />
          {copyToPages.label}
        </ContextMenuItem>
      )}
      {onDelete && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onClick={onDelete}>
            <DeleteIcon aria-hidden="true" />
            {t('SourceDeleteTitle')}
          </ContextMenuItem>
        </>
      )}
    </ContextMenuPopup>
  );
}
