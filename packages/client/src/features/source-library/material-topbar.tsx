import type { Source } from '@study/server/api';
import { useMemo } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';
import { sourceIcons } from '#client/lib/source-icons.ts';
import { usePageTopbar } from '#client/lib/topbar.tsx';

/** Names the open material, with its kind and icon, in the shell top bar. */
export function useMaterialTopbar(data: Source | undefined) {
  const { t } = useI18n();
  const name = data?.name;
  const kind = data?.kind;
  const topbar = useMemo(() => {
    if (name === undefined || kind === undefined) return undefined;

    const Icon = sourceIcons[kind];

    return { title: name, icon: <Icon aria-hidden="true" />, kind: t(`sourceKind.${kind}`) };
  }, [name, kind, t]);

  usePageTopbar(topbar);
}
