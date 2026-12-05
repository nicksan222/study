import { age } from '@study/localization';
import type { NoteId, ProjectId } from '@study/server/api';
import { Button, Notebook, RetryButton, StateMessage, useNowMinute } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { projectSearch } from '#client/lib/navigation/search-project.ts';

/** The listed copy of a note, readable from the sidebar list while the note itself is not. */
export function useListedNote(id: NoteId, project: ProjectId | undefined) {
  const notes = useQuery(orpc.notes.list.queryOptions({ input: { limit: 100, project } }));

  return notes.data?.items.find((note) => note.id === id);
}

/** Note-shaped placeholder that names the note being opened. */
export function NoteOpening({ title }: { title?: string }) {
  const { t } = useI18n();

  return <Notebook.Skeleton label={title ? t('NoteOpening', { title }) : t('LoadingStudy')} />;
}

/** Explains a failed note read, keeping retry and the rest of the subject's notes in reach. */
export function NoteOpenError({
  id,
  project,
  title,
  savedAt,
  onRetry
}: {
  id: NoteId;
  project: ProjectId | undefined;
  title?: string;
  savedAt?: bigint;
  onRetry: () => void;
}) {
  const { t, locale } = useI18n();
  const now = useNowMinute();
  const since = savedAt === undefined ? undefined : now - Number(savedAt);

  return (
    <StateMessage
      placement="page"
      tone="error"
      art="note"
      title={t('NoteOpenErrorTitle')}
      body={title ? t('NoteOpenErrorBody', { title }) : t('NoteOpenErrorUnnamed')}
      fact={
        since === undefined
          ? undefined
          : since < 60
            ? t('NoteLastSavedNow')
            : t('NoteLastSaved', { age: age(locale, since) })
      }
      actions={
        <>
          <RetryButton
            variant="default"
            size="default"
            onClick={onRetry}
            label={t('SubjectTryAgain')}
          />
          <Button variant="outline" render={<Link to="/notes" search={projectSearch(project)} />}>
            {t('AllNotes')}
          </Button>
        </>
      }
      detail={t('NoteReadFailed', { id: String(id) })}
    />
  );
}
