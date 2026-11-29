import type { Note, projectSchema } from '@study/contracts';
import { rpc } from '@study/contracts/react';
import { AddIcon, BookIcon, DeleteIcon, RenameIcon } from '@study/icons';
import {
  Assistant,
  Dialog,
  DialogFormActions,
  DialogHeading,
  DialogPopup,
  ErrorState,
  Field,
  Input,
  WorkspaceSurface
} from '@study/ui';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { NoteDeleteDialog } from '#client/features/note-workspace/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import type { useAssistant } from './use-assistant';

type Model = Pick<ReturnType<typeof useAssistant>, 'createChat' | 'newChat' | 'note'>;

/** Chat-level actions and the subject the chat draws its context from. */
export function AssistantDetails({
  model,
  subject
}: {
  model: Model;
  subject?: typeof projectSchema.Type;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'rename' | 'delete'>();
  const chat = model.note.data;

  return (
    <>
      <Assistant.Details>
        <Assistant.DetailsItem
          icon={<AddIcon aria-hidden="true" />}
          disabled={model.createChat.isPending}
          onClick={model.newChat}
        >
          {t('AssistantNewChat')}
        </Assistant.DetailsItem>
        <Assistant.DetailsItem
          icon={<RenameIcon aria-hidden="true" />}
          disabled={!chat}
          onClick={() => setDialog('rename')}
        >
          {t('AssistantRenameChat')}
        </Assistant.DetailsItem>
        {subject && (
          <>
            <Assistant.DetailsCaption>{t('AssistantContext')}</Assistant.DetailsCaption>
            <Assistant.DetailsItem
              icon={<BookIcon aria-hidden="true" />}
              onClick={() =>
                void navigate({ to: '/projects', search: { project: String(subject.id) } })
              }
            >
              {subject.name}
            </Assistant.DetailsItem>
          </>
        )}
        <Assistant.DetailsGroup>
          <Assistant.DetailsItem
            icon={<DeleteIcon aria-hidden="true" />}
            disabled={!chat}
            onClick={() => setDialog('delete')}
          >
            {t('AssistantDeleteChat')}
          </Assistant.DetailsItem>
        </Assistant.DetailsGroup>
      </Assistant.Details>
      {model.createChat.isError && (
        <ErrorState layout="inline" title={t('AssistantActionFailed')} />
      )}
      {chat && (
        <Dialog
          open={dialog === 'rename'}
          onOpenChange={(open) => setDialog(open ? 'rename' : undefined)}
        >
          <DialogPopup closeLabel={t('Close')}>
            <DialogHeading title={<> {t('AssistantRenameChat')} </>} />
            {dialog === 'rename' && <RenameForm chat={chat} onSaved={() => setDialog(undefined)} />}
          </DialogPopup>
        </Dialog>
      )}
      {chat && (
        <NoteDeleteDialog
          id={chat.id}
          open={dialog === 'delete'}
          onOpenChange={(open) => setDialog(open ? 'delete' : undefined)}
        />
      )}
    </>
  );
}

function RenameForm({ chat, onSaved }: { chat: Note; onSaved: () => void }) {
  const { t } = useI18n();
  const [title, setTitle] = useState(chat.title);
  const rename = rpc.notes.rename.useMutation();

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
