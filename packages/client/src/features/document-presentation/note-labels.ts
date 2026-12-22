import { noteEditorLabels, writingEditorLabels } from '@study/localization';

import { useI18n } from '#client/lib/i18n.tsx';

export function useNoteLabels() {
  const { t } = useI18n();

  return noteEditorLabels(t);
}

export function useWritingEditorLabels() {
  const { t } = useI18n();

  return writingEditorLabels(t);
}
