import { CopyIcon, LinkIcon, CodeIcon, OpenIcon } from '@study/icons';
import { ContextMenu, ContextMenuTrigger, ContextMenuPopup, ContextMenuItem } from '@study/ui';
import { Link, useRouter } from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { appUrl, copyText, markdownLink } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

type Destination = '/notes' | '/uploads' | '/practice' | '/shorts' | '/assistant' | '/projects';

/** Opens a sidebar destination or copies its name or link, keeping the subject scope of the link. */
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
  const url = () => appUrl(router.buildLocation({ to, search }).href);

  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} />
      <ContextMenuPopup aria-label={label}>
        <ContextMenuItem render={<Link to={to} search={search} onClick={onNavigate} />}>
          <OpenIcon aria-hidden="true" />
          {t('ContextMenuOpen')}
        </ContextMenuItem>
        <ContextMenuItem onClick={() => void copyText(url())}>
          <LinkIcon aria-hidden="true" />
          {t('CopyLink')}
        </ContextMenuItem>
        <ContextMenuItem onClick={() => void copyText(markdownLink(label, url()))}>
          <CodeIcon aria-hidden="true" />
          {t('CopyMarkdownLink')}
        </ContextMenuItem>
        <ContextMenuItem onClick={() => void copyText(label)}>
          <CopyIcon aria-hidden="true" />
          {t('ContextMenuCopyName')}
        </ContextMenuItem>
      </ContextMenuPopup>
    </ContextMenu>
  );
}
