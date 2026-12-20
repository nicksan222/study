import { ArchiveIcon, OpenIcon } from '@study/icons';
import type { MaterialSummaryDto } from '@study/server/api';
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuPopup,
  ContextMenuItem,
  ContextMenuSeparator,
  toastManager
} from '@study/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import type { ReactElement } from 'react';
import { useState } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { AttemptsDialog } from './history-dialog';
import { PracticeMaterialMenuItems } from './material-menu-items';
import { useMaterialArchive } from './practice.queries';

/** Shares the practice destinations and archive operation with the workspace actions. */
export function PracticeSidebarContextMenu({
  material,
  project,
  active,
  children
}: {
  material: MaterialSummaryDto;
  project?: string;
  active: boolean;
  children: ReactElement;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [history, setHistory] = useState(false);
  const archive = useMaterialArchive(material.id, false);
  const search =
    (project ?? material.projectIds[0]?.toString())
      ? { project: project ?? material.projectIds[0]?.toString() }
      : {};
  const destination =
    material.kind === 'flashcards' ? '/flashcards/$materialId' : '/practice/$materialId';
  const params = { materialId: String(material.id) };

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger render={children} />
        <ContextMenuPopup>
          <ContextMenuItem render={<Link to={destination} params={params} search={search} />}>
            <OpenIcon aria-hidden="true" />
            {t('OpenPractice')}
          </ContextMenuItem>
          <PracticeMaterialMenuItems
            materialId={String(material.id)}
            kind={material.kind}
            title={material.title}
            search={search}
            onAttempts={() => setHistory(true)}
          />
          <ContextMenuSeparator />
          <ContextMenuItem
            disabled={archive.isPending}
            onClick={() =>
              void archive
                .mutateAsync()
                .then(() => {
                  if (active) void navigate({ to: '/practice', search });
                })
                .catch(() => toastManager.add({ title: t('PracticeArchiveError'), type: 'error' }))
            }
          >
            <ArchiveIcon aria-hidden="true" />
            {t('PracticeArchiveMaterial')}
          </ContextMenuItem>
        </ContextMenuPopup>
      </ContextMenu>
      {history && <AttemptsDialog id={material.id} open onOpenChange={setHistory} />}
    </>
  );
}
