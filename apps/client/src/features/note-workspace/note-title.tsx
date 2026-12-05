import type { NoteId } from '@study/server/api';
import { WritingTitle } from '@study/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { NoteError } from './status';

export function NoteTitleEdit({ id, title }: { id: NoteId; title: string }) {
  const { t } = useI18n();
  const rename = useMutation(orpc.notes.rename.mutationOptions());
  const [draft, setDraft] = useState<string>();

  return (
    <>
      <WritingTitle
        aria-label={t('NoteName')}
        value={draft ?? title}
        placeholder={t('NoteUntitled')}
        maxLength={200}
        readOnly={rename.isPending}
        onChange={(event) => setDraft(event.currentTarget.value.replace(/\n/g, ' '))}
        onBlur={() => {
          if (rename.isPending) return;

          const next = draft?.trim();

          if (!next || next === title) {
            setDraft(undefined);

            return;
          }

          setDraft(next);
          rename.mutate({ id, title: next }, { onSuccess: () => setDraft(undefined) });
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;

          event.preventDefault();
          event.currentTarget.blur();
        }}
      />
      {rename.error && <NoteError error={rename.error} />}
    </>
  );
}
