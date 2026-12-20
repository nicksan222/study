import { toastManager } from '@study/ui';

import { copyText } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

/** Copies menu text and reports the outcome, since a menu closes before the learner can see it. */
export function useCopyAction() {
  const { t } = useI18n();

  return (value: string) =>
    void copyText(value).then(
      () => toastManager.add({ title: t('MaterialCopied'), type: 'success' }),
      () => toastManager.add({ title: t('DocumentCopyFailed'), type: 'error' })
    );
}
