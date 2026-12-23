import type { NoteId } from '@study/server/api';
import { Loading, WritingSurface } from '@study/ui';
import type { RichNoteEditorHandle } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode, RefObject } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { useBodyAutosave } from './body-autosave.queries';
import { NoteEditor } from './note-editor';
import { NoteTitleEdit } from './note-title';
import { SaveRecoveryNotice } from './save-recovery';
import { useSourceInsertAction } from './source-insert-action';
import { NoteReadError } from './status';

type WritingControls = {
  editor: RefObject<RichNoteEditorHandle | null>;
  onOpenSources: () => void;
};

export function NotebookBody({
  id,
  title,
  ...controls
}: { id: NoteId; title: string } & WritingControls) {
  const { t } = useI18n();
  const body = useQuery(orpc.notes.body.queryOptions({ input: { noteId: id } }));
  const heading = (
    <NoteTitleEdit
      key={String(id)}
      id={id}
      title={title}
      onEnter={() => {
        const writing = controls.editor.current;

        writing?.restoreSelection(writing.selection(), { focus: true, reveal: true });
      }}
    />
  );

  if (body.data)
    return <NotebookWriting id={id} saved={body.data} heading={heading} {...controls} />;

  return (
    <WritingSurface heading={heading}>
      {body.error ? (
        <NoteReadError error={body.error} retry={() => void body.refetch()} />
      ) : (
        <Loading label={t('LoadingStudy')} />
      )}
    </WritingSurface>
  );
}

function NotebookWriting({
  id,
  saved,
  heading,
  editor,
  onOpenSources
}: WritingControls & {
  id: NoteId;
  saved: Parameters<typeof useBodyAutosave>[1];
  heading: ReactNode;
}) {
  const { t } = useI18n();
  const { draft, resume, setText, retry, acceptSaved } = useBodyAutosave(id, saved);
  const insertActions = useSourceInsertAction(onOpenSources);
  const status = draft.pending
    ? 'NoteAutosaving'
    : draft.text !== draft.saved.text
      ? 'NoteAutosavePending'
      : 'NoteAutosaved';

  return (
    <WritingSurface heading={heading} status={draft.error ? undefined : t(status)}>
      {!!draft.error && (
        <SaveRecoveryNotice conflict={!!draft.conflict} onAccept={acceptSaved} onRetry={retry} />
      )}
      <NoteEditor
        ref={editor}
        insertActions={insertActions}
        targetKey={id}
        value={draft.text}
        onChange={setText}
        resume={resume}
        variant="writing"
      />
    </WritingSurface>
  );
}
