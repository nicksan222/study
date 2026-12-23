import type { NoteId } from '@study/server/api';
import { WritingTitle } from '@study/ui';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { NoteError } from './status';

const saveDelay = 650;

type NoteTitleProps = {
  id: NoteId;
  title: string;
  /** Moves on to the note's text. */
  onEnter: () => void;
};

/** Saves the title while it is typed, and shows the draft until the saved title catches up. */
export function NoteTitleEdit({ id, title, onEnter }: NoteTitleProps) {
  const { t } = useI18n();
  // One scope per note keeps renames in the order they were typed.
  const rename = useMutation(
    orpc.notes.rename.mutationOptions({ scope: { id: `note-title-${id}` } })
  );
  const [draft, setDraft] = useState<string>();
  const next = draft?.trim();
  const current = rename.isPending ? rename.variables.title : title;
  const unsaved = next && next !== current ? next : undefined;
  // A title already sent is not sent again on its own: it is saved, or it failed and waits for the person.
  const waiting = unsaved === rename.variables?.title ? undefined : unsaved;
  const save = useEffectEvent((value: string | undefined) => {
    if (value) rename.mutate({ id, title: value });
  });
  const leave = useEffectEvent(() => save(waiting));

  if (draft === title && !rename.isPending) setDraft(undefined);

  useEffect(() => {
    if (!waiting) return;

    const timer = window.setTimeout(() => save(waiting), saveDelay);

    return () => window.clearTimeout(timer);
  }, [waiting]);
  useEffect(() => () => leave(), []);

  return (
    <>
      <WritingTitle
        aria-label={t('NoteName')}
        value={draft ?? title}
        placeholder={t('NoteUntitled')}
        maxLength={200}
        onChange={(event) => setDraft(event.currentTarget.value.replace(/\n/g, ' '))}
        onBlur={() => {
          setDraft(next && next !== title ? next : undefined);

          if (unsaved) rename.mutate({ id, title: unsaved });
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;

          event.preventDefault();
          event.currentTarget.blur();
          onEnter();
        }}
      />
      {rename.error && <NoteError error={rename.error} />}
    </>
  );
}
