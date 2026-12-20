import type { Note, NoteId } from '@study/server/api';
import {
  Dialog,
  DialogFormActions,
  DialogHeading,
  DialogPopup,
  ErrorState,
  Field,
  Input,
  WorkspaceSurface
} from '@study/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { ComponentType } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

/** A chat is a note, so its deletion is the notes workspace's dialog, supplied by the page. */
export type DeleteDialog = ComponentType<{
  id: NoteId;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}>;

type ChatName = Pick<Note, 'id' | 'title'>;

/** Renames a chat; shared by the chat details and the saved chats' menu. */
export function RenameChatDialog({
  chat,
  open,
  onOpenChange
}: {
  chat: ChatName;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup closeLabel={t('Close')}>
        <DialogHeading title={<> {t('AssistantRenameChat')} </>} />
        {open && <RenameForm chat={chat} onSaved={() => onOpenChange(false)} />}
      </DialogPopup>
    </Dialog>
  );
}

function RenameForm({ chat, onSaved }: { chat: ChatName; onSaved: () => void }) {
  const { t } = useI18n();
  const [title, setTitle] = useState(chat.title);
  const rename = useMutation(orpc.notes.rename.mutationOptions());

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void rename.mutateAsync({ id: chat.id, title: title.trim() }).then(onSaved, () => {});
      }}
    >
      <WorkspaceSurface.ContextDialogBody>
        <Field label={<> {t('AssistantChatName')} </>}>
          <Input
            value={title}
            disabled={rename.isPending}
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        {rename.isError && <ErrorState layout="inline" title={t('AssistantActionFailed')} />}
      </WorkspaceSurface.ContextDialogBody>
      <DialogFormActions
        cancelLabel={t('Cancel')}
        submitLabel={t(rename.isPending ? 'NoteSaving' : 'Save')}
        pending={rename.isPending}
        disabled={!title.trim()}
      />
    </form>
  );
}
