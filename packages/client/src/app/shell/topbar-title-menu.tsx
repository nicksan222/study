import { CopyIcon, LinkIcon } from '@study/icons';
import { ContextMenu, ContextMenuItem, ContextMenuPopup, ContextMenuTrigger } from '@study/ui';
import { useLocation } from '@tanstack/react-router';

import { appUrl, copyText, deferContextMenu } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

/** The top bar names the open page, so its title's menu copies that name or a link back to it. */
export function TopbarTitleMenu({ title }: { title: string }) {
  const { t } = useI18n();
  const href = useLocation({ select: (location) => location.href });

  return (
    <ContextMenu>
      <ContextMenuTrigger render={<span />} onContextMenu={deferContextMenu}>
        {title}
      </ContextMenuTrigger>
      <ContextMenuPopup aria-label={title}>
        <ContextMenuItem onClick={() => void copyText(title)}>
          <CopyIcon aria-hidden="true" />
          {t('CopyTitle')}
        </ContextMenuItem>
        <ContextMenuItem onClick={() => void copyText(appUrl(href))}>
          <LinkIcon aria-hidden="true" />
          {t('CopyLink')}
        </ContextMenuItem>
      </ContextMenuPopup>
    </ContextMenu>
  );
}
