import { SavedIcon, UnsavedIcon, SaveErrorIcon } from '@study/icons';
import { Button, ErrorState, WorkspaceDeskSurface as Desk } from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

export function SaveRecoveryNotice({
  conflict,
  onAccept,
  onRetry
}: {
  conflict: boolean;
  onAccept: () => void;
  onRetry: () => void;
}) {
  const { t } = useI18n();

  return (
    <ErrorState
      layout="inline"
      title={t(conflict ? 'NoteAutosaveConflict' : 'NoteAutosaveFailed')}
      action={
        <Button size="sm" variant="outline" onClick={conflict ? onAccept : onRetry}>
          {t(conflict ? 'NoteUseSavedPage' : 'NoteRetrySave')}
        </Button>
      }
    />
  );
}

export function SaveStatus({
  pending,
  dirty,
  failed
}: {
  pending: boolean;
  dirty: boolean;
  failed: boolean;
}) {
  const { t } = useI18n();
  const Icon = failed ? SaveErrorIcon : dirty ? UnsavedIcon : SavedIcon;

  return (
    <Desk.SaveStatus role="status">
      <Icon size={14} />
      {t(pending ? 'NoteAutosaving' : dirty ? 'NoteAutosavePending' : 'NoteAutosaved')}
    </Desk.SaveStatus>
  );
}
