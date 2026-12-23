import { SourcesIcon } from '@study/icons';
import type { WritingInsertAction } from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

/** The "/" menu's way to the subject's materials, where a passage can be quoted. */
export function useSourceInsertAction(onOpenSources: () => void): WritingInsertAction[] {
  const { t } = useI18n();

  return [{ id: 'source', label: t('NoteInsertSource'), Icon: SourcesIcon, run: onOpenSources }];
}
