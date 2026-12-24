import { AiIcon, ContextMenuItem } from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

import type { useRegenerateNoteTitle } from './note-title.queries';

/** Regenerates a note's or chat's title; the row holds the request so it outlives the closed menu. */
export function RegenerateTitleMenuItem({
  title
}: {
  title: ReturnType<typeof useRegenerateNoteTitle>;
}) {
  const { t } = useI18n();

  return (
    <ContextMenuItem
      disabled={title.pending || title.readiness !== 'ready'}
      onClick={title.regenerate}
      title={title.readiness === 'setup' ? t('AiReadinessSetup') : undefined}
    >
      <AiIcon working={title.pending} />
      {t('RegenerateTitle')}
    </ContextMenuItem>
  );
}
