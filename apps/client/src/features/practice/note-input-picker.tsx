import type { ContentInput, NoteCursor, NoteId, ProjectId } from '@study/contracts';
import { NoteIcon } from '@study/icons';
import { ErrorState, Loading, RetryButton, Settings, useNowMinute } from '@study/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import {
  CursorWindowActions,
  useCursorRecovery,
  useCursorWindow
} from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

import { matchesSourceQuery, useSourceAge } from './source-row-details';

type NoteInput = Extract<ContentInput, { kind: 'note' }>;

export function NoteInputPicker({
  project,
  query,
  inputs,
  onChange,
  disabled,
  onCapturePending
}: {
  project: ProjectId;
  query: string;
  inputs: ContentInput[];
  onChange: Dispatch<SetStateAction<ContentInput[]>>;
  disabled: boolean;
  onCapturePending: (pending: boolean) => void;
}) {
  const { t } = useI18n();
  const age = useSourceAge(useNowMinute());
  const window = useCursorWindow<NoteCursor>(String(project));
  const notes = useQuery(
    orpc.notes.list.queryOptions({
      input: { project, limit: window.limit, before: window.cursor }
    })
  );
  const { captures, capture, change } = useNoteCapture(project, onChange, onCapturePending);

  useCursorRecovery(window, notes.error);

  const visible = (notes.data?.items ?? []).filter((note) =>
    matchesSourceQuery(note.title || t('NoteUntitled'), query)
  );

  return (
    <Settings.Section title={t('Notes')}>
      {notes.isPending && <Loading label={t('LoadingStudy')} layout="panel" />}
      {notes.isError && (
        <ErrorState
          layout="inline"
          title={t('QuizInputsError')}
          action={<RetryButton label={t('Retry')} onClick={() => void notes.refetch()} />}
        />
      )}
      {capture.isError && <ErrorState layout="inline" title={t('QuizInputsError')} />}
      <Settings.Group>
        {visible.map((note) => {
          const captured = captures.get(note.id);
          const selected =
            !!captured &&
            inputs.some((input) => input.kind === 'note' && input.contextId === captured.contextId);

          const title = note.title || t('NoteUntitled');

          return (
            <Settings.ToggleRow
              key={String(note.id)}
              icon={<NoteIcon />}
              title={title}
              description={age(note.updatedAt, 'PracticeSourceEdited', 'PracticeSourceEditedNow')}
              checked={selected}
              disabled={disabled || capture.isPending || (!selected && inputs.length >= 20)}
              onCheckedChange={(checked) => change(note.id, checked, captured)}
            />
          );
        })}
      </Settings.Group>
      {notes.isSuccess && !visible.length && (
        <EmptyNoteResults hasNotes={!!notes.data.items.length} />
      )}
      <CursorWindowActions
        {...window}
        hasMore={!!notes.data?.next}
        pending={notes.isFetching}
        more={() => window.more(notes.data?.next)}
      />
    </Settings.Section>
  );
}

function useNoteCapture(
  project: ProjectId,
  onChange: Dispatch<SetStateAction<ContentInput[]>>,
  onCapturePending: (pending: boolean) => void
) {
  const [captures, setCaptures] = useState<ReadonlyMap<NoteId, NoteInput>>(() => new Map());
  const capture = useMutation({
    mutationFn: async (noteId: NoteId) => {
      const input = await orpc.notes.captureStudyEvidence.call({ noteId, projectId: project });

      setCaptures((previous) => new Map(previous).set(noteId, input));
      onChange((previous) => [...previous, input]);

      return input;
    }
  });

  function captureNote(noteId: NoteId) {
    onCapturePending(true);
    void capture
      .mutateAsync(noteId)
      .catch(() => undefined)
      .finally(() => onCapturePending(false));
  }

  const change = (noteId: NoteId, checked: boolean, captured?: NoteInput) => {
    if (!checked && captured) {
      onChange((previous) =>
        previous.filter((input) => input.kind !== 'note' || input.contextId !== captured.contextId)
      );
    } else if (checked && captured) {
      onChange((previous) => (previous.length < 20 ? [...previous, captured] : previous));
    } else if (checked) captureNote(noteId);
  };

  return { captures, capture, change };
}

function EmptyNoteResults({ hasNotes }: { hasNotes: boolean }) {
  const { t } = useI18n();

  return (
    <Settings.Feedback>{t(hasNotes ? 'PracticeSourcesNoMatch' : 'PagesNoNotes')}</Settings.Feedback>
  );
}
