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
      disabled={title.disabled}
      onClick={title.run}
      title={title.reason && t(title.reason)}
      aria-haspopup={title.popup}
    >
      <AiIcon working={title.working} />
      {t(title.paused ? 'RegenerateTitlePaused' : 'RegenerateTitle')}
    </ContextMenuItem>
  );
}
