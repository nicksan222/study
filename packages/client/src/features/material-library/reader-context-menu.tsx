import { CopyIcon, DeleteIcon, DownloadIcon, HistoryIcon, LinkIcon, OpenIcon } from '@study/icons';
import type { MaterialId, MaterialVersionDetailDto, MaterialVersionId } from '@study/server/api';
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuSeparator,
  ContextMenuSubmenu,
  ContextMenuSubmenuPopup,
  ContextMenuSubmenuTrigger,
  ContextMenuTrigger
} from '@study/ui';
import { Link, useRouter, useSearch } from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { appUrl, deferContextMenu, markdownLink } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { useCopyAction } from '../document-presentation';
import type { LifecycleController } from './material-lifecycle';
import { exportFormatLabels, exportFormats } from './reader-export';
import type { MaterialExport } from './reader-export';

/**
 * The material reader's document menu: copy its link or title, export the shown version,
 * return to the current version and open the same cleanup flows as the reader Actions.
 */
export function MaterialReaderContextMenu({
  id,
  title,
  version,
  current,
  exporter,
  lifecycle,
  children
}: {
  id: MaterialId;
  title: string;
  version: MaterialVersionDetailDto;
  current: MaterialVersionId;
  exporter: MaterialExport;
  lifecycle: LifecycleController;
  children: ReactElement;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const search = useSearch({ from: '__root__' });
  const params = { materialId: String(id) };
  const copy = useCopyAction();
  const link = () =>
    appUrl(
      router.buildLocation({
        to: '/materials/$materialId',
        params,
        search: { ...search, version: String(version.id) }
      }).href
    );

  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} onContextMenu={deferContextMenu} />
      <ContextMenuPopup>
        <ContextMenuSubmenu>
          <ContextMenuSubmenuTrigger>
            <CopyIcon aria-hidden="true" />
            {t('Copy')}
          </ContextMenuSubmenuTrigger>
          <ContextMenuSubmenuPopup>
            <ContextMenuItem onClick={() => copy(link())}>
              <LinkIcon aria-hidden="true" />
              {t('CopyLink')}
            </ContextMenuItem>
            <ContextMenuItem onClick={() => copy(title)}>{t('CopyTitle')}</ContextMenuItem>
            <ContextMenuItem onClick={() => copy(markdownLink(title, link()))}>
              {t('CopyMarkdownLink')}
            </ContextMenuItem>
          </ContextMenuSubmenuPopup>
        </ContextMenuSubmenu>
        <ContextMenuSubmenu>
          <ContextMenuSubmenuTrigger disabled={exporter.busy}>
            <DownloadIcon aria-hidden="true" />
            {t('ContextMenuExportAs')}
          </ContextMenuSubmenuTrigger>
          <ContextMenuSubmenuPopup>
            {exportFormats.map((format) => (
              <ContextMenuItem
                key={format}
                disabled={exporter.busy}
                onClick={() => void exporter.download(format)}
              >
                {t(exportFormatLabels[format])}
              </ContextMenuItem>
            ))}
          </ContextMenuSubmenuPopup>
        </ContextMenuSubmenu>
        {version.id !== current && (
          <ContextMenuItem
            render={
              <Link
                to="/materials/$materialId"
                params={params}
                search={{ ...search, version: String(current) }}
              />
            }
          >
            <OpenIcon aria-hidden="true" />
            {t('ContextMenuCurrentVersion')}
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem disabled={lifecycle.busy} onClick={() => lifecycle.setMode('prune')}>
          <HistoryIcon aria-hidden="true" />
          {t('PagePrune')}
        </ContextMenuItem>
        <ContextMenuItem
          variant="destructive"
          disabled={lifecycle.busy}
          onClick={() => lifecycle.setMode('delete')}
        >
          <DeleteIcon aria-hidden="true" />
          {t('PageDelete')}
        </ContextMenuItem>
      </ContextMenuPopup>
    </ContextMenu>
  );
}
