import { LinkIcon, OpenIcon } from '@study/icons';
import { ContextMenu, ContextMenuTrigger, ContextMenuPopup, ContextMenuItem } from '@study/ui';
import { Link, useRouter } from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { appUrl, copyText } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

type Destination = '/notes' | '/uploads' | '/practice' | '/assistant' | '/projects';

/** Opens a sidebar destination or copies its link, keeping the subject scope of the link. */
export function NavigationLinkMenu({
  to,
  search,
  label,
  onNavigate,
  children
}: {
  to: Destination;
  search: { project?: string };
  label: string;
  onNavigate?: () => void;
  children: ReactElement;
}) {
  const { t } = useI18n();
  const router = useRouter();

  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} />
      <ContextMenuPopup aria-label={label}>
        <ContextMenuItem render={<Link to={to} search={search} onClick={onNavigate} />}>
          <OpenIcon aria-hidden="true" />
          {t('ContextMenuOpen')}
        </ContextMenuItem>
        <ContextMenuItem
          onClick={() => void copyText(appUrl(router.buildLocation({ to, search }).href))}
        >
          <LinkIcon aria-hidden="true" />
          {t('CopyLink')}
        </ContextMenuItem>
      </ContextMenuPopup>
    </ContextMenu>
  );
}
