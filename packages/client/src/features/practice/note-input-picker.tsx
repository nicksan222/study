import { NoteIcon } from '@study/icons';
import type { ContentInput, NoteId, ProjectId } from '@study/server/api';
import { ErrorState, Loading, RetryButton, Settings, useNowMinute } from '@study/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { CursorWindowActions } from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

import { useRecoveringNoteList } from '../note-workspace/note-reads';
import { matchesSourceQuery, useSourceAge } from './source-row-details';
import { maximumSources, SourceSelectionToggle, withInputs } from './source-selection-toggle';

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
  const { capture, isSelected, select, clear } = useNoteCapture(
    project,
    inputs,
    onChange,
    onCapturePending
  );
  const { state: notes, pagination: window } = useRecoveringNoteList(project);

  const { items = [], next } = notes.data ?? {};
  const visible = items.filter((note) =>
    matchesSourceQuery(note.title || t('NoteUntitled'), query)
  );
  const busy = disabled || capture.isPending;
  const unselected = visible.flatMap((note) => (isSelected(note.id) ? [] : note.id));

  return (
    <Settings.Section
      title={t('Notes')}
      actions={
        <SourceSelectionToggle
          group={t('Notes')}
          selected={visible.length - unselected.length}
          unselected={unselected.length}
          total={inputs.length}
          disabled={busy}
          onSelect={() => select(unselected.slice(0, maximumSources - inputs.length))}
          onClear={() => clear(visible.map((note) => note.id))}
        />
      }
    >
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
        {visible.map((note) => (
          <NoteInputRow
            key={String(note.id)}
            note={note}
            selected={isSelected(note.id)}
            full={inputs.length >= maximumSources}
            disabled={busy}
            onSelectedChange={(selected) => (selected ? select : clear)([note.id])}
          />
        ))}
      </Settings.Group>
      {notes.isSuccess && !visible.length && (
        <Settings.Feedback>
          {t(items.length ? 'PracticeSourcesNoMatch' : 'PagesNoNotes')}
        </Settings.Feedback>
      )}
      <CursorWindowActions
        {...window}
        hasMore={!!next}
        pending={notes.isFetching}
        more={() => window.more(next)}
      />
    </Settings.Section>
  );
}

function NoteInputRow({
  note,
  selected,
  full,
  disabled,
  onSelectedChange
}: {
  note: { title: string; updatedAt: bigint };
  selected: boolean;
  /** Whether the selection already holds as many sources as one request accepts. */
  full: boolean;
  disabled: boolean;
  onSelectedChange: (selected: boolean) => void;
}) {
  const { t } = useI18n();
  const age = useSourceAge(useNowMinute());

  return (
    <Settings.ToggleRow
      icon={<NoteIcon />}
      title={note.title || t('NoteUntitled')}
      description={age(note.updatedAt, 'PracticeSourceEdited', 'PracticeSourceEditedNow')}
      checked={selected}
      disabled={disabled || (full && !selected)}
      onCheckedChange={onSelectedChange}
    />
  );
}

function useNoteCapture(
  project: ProjectId,
  inputs: readonly ContentInput[],
  onChange: Dispatch<SetStateAction<ContentInput[]>>,
  onCapturePending: (pending: boolean) => void
) {
  const [captures, setCaptures] = useState<ReadonlyMap<NoteId, NoteInput>>(() => new Map());
  const capture = useMutation({
    mutationFn: async (noteIds: readonly NoteId[]) => {
      const results = await Promise.allSettled(
        noteIds.map(
          async (noteId) =>
            captures.get(noteId) ??
            (await orpc.notes.captureStudyEvidence.call({ noteId, projectId: project }))
        )
      );
      const captured = new Map<NoteId, NoteInput>();

      for (const [index, result] of results.entries()) {
        const noteId = noteIds[index];

        if (noteId !== undefined && result.status === 'fulfilled')
          captured.set(noteId, result.value);
      }

      setCaptures((previous) => new Map([...previous, ...captured]));
      onChange((previous) => withInputs(previous, [...captured.values()]));

      const failure = results.find((result) => result.status === 'rejected');

      if (failure) throw failure.reason;
    }
  });

  const selected = new Set(
    inputs.flatMap((input) => (input.kind === 'note' ? input.contextId : []))
  );

  function isSelected(noteId: NoteId) {
    const captured = captures.get(noteId);

    return !!captured && selected.has(captured.contextId);
  }

  function select(noteIds: readonly NoteId[]) {
    onCapturePending(true);
    void capture
      .mutateAsync(noteIds)
      .catch(() => undefined)
      .finally(() => onCapturePending(false));
  }

  function clear(noteIds: readonly NoteId[]) {
    const contexts = new Set(noteIds.map((noteId) => captures.get(noteId)?.contextId));

    onChange((previous) =>
      previous.filter((input) => input.kind !== 'note' || !contexts.has(input.contextId))
    );
  }

  return { capture, isSelected, select, clear };
}
