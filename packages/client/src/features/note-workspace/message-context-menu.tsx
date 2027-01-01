import {
  EditIcon,
  RewriteIcon,
  SummarizeIcon,
  RefineIcon,
  AcceptIcon,
  ChecklistIcon,
  ConvertToTextIcon,
  HistoryIcon
} from '@study/icons';
import type { VersionId } from '@study/server/api';
import {
  ChatMessageContent,
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuPopup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSubmenu,
  ContextMenuSubmenuPopup,
  ContextMenuSubmenuTrigger
} from '@study/ui';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { deferContextMenu, markdownQuote } from '#client/lib/context-menu.ts';

import { ArchiveMenuItem } from './archive-menu-item';
import { CopySubmenu } from './copy-submenu';
import { ItemDeletionMenu } from './item-deletion-menu';
import type { useMessageActions } from './message-actions.queries';
import { MessageDeletion } from './message-deletion';
import { selectableVersions } from './message-version-stepper';
import { MessageWorkDetails } from './message-work-details';
import type { MessageWorkTarget } from './pending-message-work.queries';

type Model = ReturnType<typeof useMessageActions>;

const actions = [
  { mode: 'edit', label: 'NoteEditNote', icon: EditIcon },
  { mode: 'improve', label: 'NoteImprove', icon: RewriteIcon },
  { mode: 'summarize', label: 'NoteSummarize', icon: SummarizeIcon },
  { mode: 'instruction', label: 'NoteCustomTransform', icon: RefineIcon },
  { mode: 'activate', label: 'NoteUseVersion', icon: AcceptIcon }
] as const;

/** Exposes selection-aware message actions through the shared context menu. */
export function MessageContextMenu({
  model,
  onVersionChange,
  children
}: {
  model: Model;
  onVersionChange?: (id: VersionId) => void;
  children: ReactNode;
}) {
  const trigger = model.origin;
  const text = model.message.versions.find((version) => version.id === model.versionId)?.text;
  const [workOpen, setWorkOpen] = useState(false);
  const [workTarget, setWorkTarget] = useState<MessageWorkTarget>();

  return (
    <>
      <MessageDeletion
        message={model.message}
        versionId={model.versionId}
        disabled={model.blocked || !!model.draft.mode}
        renderActions={(deletion) => (
          <ContextMenu>
            <ContextMenuTrigger
              ref={trigger}
              render={<ChatMessageContent />}
              tabIndex={0}
              aria-label={model.t('NoteItemActions')}
              onContextMenu={deferContextMenu}
            >
              {children}
            </ContextMenuTrigger>
            <ContextMenuPopup finalFocus={workOpen || deletion.open ? false : trigger}>
              <MessageActionItems model={model} />
              <ContextMenuSeparator />
              <CopySubmenu
                choices={[
                  { label: 'CopyText', value: text },
                  { label: 'ContextCopyQuote', value: text && markdownQuote(text) }
                ]}
              />
              {onVersionChange && (
                <MessageVersionSubmenu
                  model={model}
                  disabled={model.blocked || !!model.draft.mode}
                  onVersionChange={onVersionChange}
                />
              )}
              <ContextMenuItem
                onClick={() => {
                  setWorkTarget({
                    noteId: model.message.noteId,
                    messageId: model.message.id,
                    versionId: model.versionId
                  });
                  setWorkOpen(true);
                }}
              >
                <ChecklistIcon aria-hidden="true" />
                {model.t('NoteWorkDetails')}
              </ContextMenuItem>
              <ArchiveMenuItem
                noteId={model.message.noteId}
                target={{ kind: 'message', id: model.message.id }}
                disabled={model.blocked || !!model.draft.mode}
              />
              <ItemDeletionMenu {...deletion} />
            </ContextMenuPopup>
          </ContextMenu>
        )}
      />
      <MessageWorkDetails
        open={workOpen}
        onOpenChange={setWorkOpen}
        target={workTarget}
        finalFocus={trigger}
      />
    </>
  );
}

/** An action is unavailable while another runs, and only some apply to the shown version. */
function actionDisabled(model: Model, mode: (typeof actions)[number]['mode']) {
  if (model.blocked || model.draft.mode) return true;

  if (mode === 'activate') return model.active;

  return !model.active;
}

/** The message's edit, rewrite and conversion actions. */
function MessageActionItems({ model }: { model: Model }) {
  const { conversion } = model;
  const conversionDisabled =
    actionDisabled(model, 'edit') ||
    conversion.request.disabled ||
    conversion.blocked ||
    conversion.mutation.isPending;

  return (
    <>
      {actions
        .filter(({ mode }) => mode !== 'edit' || model.message.role === 'user')
        .map(({ mode, label, icon: Icon }) => (
          <ContextMenuItem
            key={mode}
            disabled={actionDisabled(model, mode)}
            onClick={() => {
              model.open(mode);
              model.launcher.current = model.origin.current;
            }}
          >
            <Icon aria-hidden="true" />
            {model.t(label)}
          </ContextMenuItem>
        ))}
      {conversion.available && (
        <ContextMenuItem
          disabled={conversionDisabled}
          aria-haspopup={conversion.request.popup}
          title={conversion.request.reason && model.t(conversion.request.reason)}
          onClick={conversion.request.run}
        >
          <ConvertToTextIcon aria-hidden="true" />
          {model.t('NoteConvertText')}
        </ContextMenuItem>
      )}
    </>
  );
}

/** Lists the message's versions so one can be shown, like the toolbar's version stepper. */
function MessageVersionSubmenu({
  model,
  disabled,
  onVersionChange
}: {
  model: Model;
  disabled: boolean;
  onVersionChange: (id: VersionId) => void;
}) {
  const versions = selectableVersions(model.message, model.versionId);
  const latest = versions.filter((version) => version.status === 'complete').at(-1);

  if (versions.length < 2) return null;

  return (
    <ContextMenuSubmenu disabled={disabled}>
      <ContextMenuSubmenuTrigger disabled={disabled}>
        <HistoryIcon aria-hidden="true" />
        {model.t('ContextNoteVersion')}
      </ContextMenuSubmenuTrigger>
      <ContextMenuSubmenuPopup>
        <ContextMenuRadioGroup
          value={String(model.versionId)}
          onValueChange={(value: string) => {
            const version = versions.find((item) => String(item.id) === value);

            if (version) onVersionChange(version.id);
          }}
        >
          {versions.toReversed().map((version) => (
            <ContextMenuRadioItem
              key={String(version.id)}
              value={String(version.id)}
              disabled={version.status !== 'complete'}
            >
              {version.id === latest?.id
                ? model.t('NoteLatestVersionLabel', { number: String(version.number) })
                : model.t('NoteVersionLabel', { number: String(version.number) })}
            </ContextMenuRadioItem>
          ))}
        </ContextMenuRadioGroup>
      </ContextMenuSubmenuPopup>
    </ContextMenuSubmenu>
  );
}
