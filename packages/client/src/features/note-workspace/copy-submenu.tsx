import { CopyIcon } from '@study/icons';
import type { StaticMessageKey } from '@study/localization';
import {
  ContextMenuItem,
  ContextMenuSubmenu,
  ContextMenuSubmenuPopup,
  ContextMenuSubmenuTrigger
} from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

import { useCopyAction } from '../document-presentation';

export type CopyChoice = { label: StaticMessageKey; value: string | null | undefined };

/** A "Copy" submenu whose choices are disabled while their value is empty. */
export function CopySubmenu({ choices }: { choices: readonly CopyChoice[] }) {
  const { t } = useI18n();
  const copy = useCopyAction();

  return (
    <ContextMenuSubmenu>
      <ContextMenuSubmenuTrigger>
        <CopyIcon aria-hidden="true" />
        {t('Copy')}
      </ContextMenuSubmenuTrigger>
      <ContextMenuSubmenuPopup>
        {choices.map(({ label, value }) => (
          <ContextMenuItem
            key={label}
            disabled={!value?.trim()}
            onClick={() => {
              if (value?.trim()) copy(value);
            }}
          >
            {t(label)}
          </ContextMenuItem>
        ))}
      </ContextMenuSubmenuPopup>
    </ContextMenuSubmenu>
  );
}
