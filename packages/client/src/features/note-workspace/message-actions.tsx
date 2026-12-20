import {
  EditIcon,
  RewriteIcon,
  SummarizeIcon,
  RefineIcon,
  AcceptIcon,
  ArchiveIcon,
  ConvertToTextIcon,
  InfoIcon
} from '@study/icons';
import type { StaticMessageKey } from '@study/localization';
import type { VersionId } from '@study/server/api';
import {
  Button,
  ChatMessageActionToolbar,
  Dialog,
  DialogTrigger,
  DialogPopup,
  DialogHeading,
  Loading,
  Notebook,
  Tooltip,
  TooltipTrigger,
  TooltipPopup,
  WorkspaceSurface
} from '@study/ui';
import type { ReactNode } from 'react';

import {
  DictationSubmissionScope,
  DictationTextarea,
  useDictationSubmission
} from '#client/features/voice/index.ts';
import { AiReadinessNotice } from '#client/lib/ai-readiness-notice.tsx';
import { toStudyError } from '#client/lib/api/index.ts';

import { useItemArchive } from './archive.queries';
import { FailedMessageConversion } from './failed-conversion';
import { useMessageActions } from './message-actions.queries';
import { MessageContextMenu } from './message-context-menu';
import { MessageDeletion } from './message-deletion';
import { MessageNoteEditor } from './message-note-editor';
import { MessageVersionStepper } from './message-version-stepper';
import { PendingMessageWork } from './pending-message-work';
import { NoteError } from './status';

type MessageActionsModel = ReturnType<typeof useMessageActions>;

/** Keeps message actions and recoverable conversion work beside the selected version. */
export function MessageActions({
  children,
  onVersionChange,
  questionAction,
  ...props
}: Parameters<typeof useMessageActions>[0] & {
  children?: ReactNode;
  onVersionChange?: (id: VersionId) => void;
  questionAction?: ReactNode;
}) {
  const model = useMessageActions(props);
  const { draft } = model;

  return (
    <>
      <MessageContextMenu model={model} onVersionChange={onVersionChange}>
        {children}
        <MessageToolbar
          model={model}
          onVersionChange={onVersionChange}
          questionAction={questionAction}
        />
      </MessageContextMenu>
      {model.conversion.mutation.error && (
        <NoteError error={model.conversion.mutation.error} retry={model.conversion.retry} />
      )}
      {props.message.versions
        .filter(
          (version) =>
            version.origin === 'convert' &&
            (version.status === 'pending' || version.status === 'writing') &&
            version.id !== props.versionId
        )
        .map((version) => (
          <PendingMessageWork
            key={String(version.id)}
            noteId={props.message.noteId}
            messageId={props.message.id}
            versionId={version.id}
          />
        ))}
      {props.message.versions
        .filter((version) => version.origin === 'convert' && version.status === 'failed')
        .map((version) => (
          <FailedMessageConversion
            key={String(version.id)}
            message={props.message}
            version={version}
          />
        ))}
      <MessageNoteEditor model={model} recovery={<MessageRecovery model={model} />} />
      <MessageEditDialog model={model} />
      {/* Keep the launcher available behind the modal for nested-dialog focus recovery. */}
      {draft.pausedEdit && (
        <Button
          variant="ghost-muted"
          size="sm"
          disabled={model.blocked}
          onClick={() => model.open('edit')}
        >
          <EditIcon size={16} aria-hidden="true" />
          {model.t('NoteContinueEditing')}
        </Button>
      )}
      {!draft.mode && <MessageRecovery model={model} />}
    </>
  );
}

/** Shows the actions available for the current selection and draft state. */
function MessageToolbar({
  model,
  onVersionChange,
  questionAction
}: {
  model: MessageActionsModel;
  onVersionChange?: (id: VersionId) => void;
  questionAction?: ReactNode;
}) {
  const { message, t, active, draft } = model;

  return (
    <ChatMessageActionToolbar
      aria-label={t('NoteItemActions')}
      data-open={!!draft.mode || undefined}
      disclosureLabel={t('NoteItemActions')}
      primaryAction={
        message.role === 'user' && (
          <MessageActionButton
            model={model}
            mode="edit"
            disabled={!active}
            label="NoteEditNote"
            icon={<EditIcon size={16} aria-hidden="true" />}
          />
        )
      }
    >
      {onVersionChange && (
        <MessageVersionStepper
          message={message}
          versionId={model.versionId}
          disabled={model.blocked || !!draft.mode}
          onChange={onVersionChange}
        />
      )}
      <>
        <MessageActionButton
          model={model}
          mode="improve"
          disabled={!active}
          label="NoteImprove"
          icon={<RewriteIcon size={16} aria-hidden="true" />}
        />
        <MessageActionButton
          model={model}
          mode="summarize"
          disabled={!active}
          label="NoteSummarize"
          icon={<SummarizeIcon size={16} aria-hidden="true" />}
        />
        <MessageActionButton
          model={model}
          mode="instruction"
          disabled={!active}
          label="NoteCustomTransform"
          icon={<RefineIcon size={16} aria-hidden="true" />}
        />
      </>
      <MessageActionButton
        model={model}
        mode="activate"
        disabled={active}
        label="NoteUseVersion"
        icon={<AcceptIcon size={16} aria-hidden="true" />}
      />
      <MessageConversionButton model={model} />
      <MessageAvailability model={model} />
      {questionAction}
      <MessageArchiveButton model={model} />
      <MessageDeletion
        message={message}
        versionId={model.versionId}
        disabled={model.blocked || !!draft.mode}
        onVersionDeleted={
          onVersionChange ? () => onVersionChange(message.activeVersionId!) : undefined
        }
      />
    </ChatMessageActionToolbar>
  );
}

function MessageAvailability({ model }: { model: MessageActionsModel }) {
  const { t, readiness, conversion } = model;
  const conversionNotice =
    conversion.available && conversion.readiness !== 'ready' && conversion.readiness !== readiness;

  if (readiness === 'ready' && !conversionNotice) return null;

  return (
    <Dialog>
      <DialogTrigger
        render={<Button size="icon-sm" variant="ghost-muted" />}
        aria-label={t('NoteAiAvailability')}
      >
        <InfoIcon size={16} aria-hidden="true" />
        <Notebook.ActionLabel>{t('NoteAiAvailability')}</Notebook.ActionLabel>
      </DialogTrigger>
      <DialogPopup closeLabel={t('Close')}>
        <DialogHeading title={t('NoteAiAvailability')} density="compact" />
        <WorkspaceSurface.ContextDialogBody>
          <AiReadinessNotice state={readiness} />
          {conversionNotice && (
            <>
              <Notebook.SectionTitle>{t('NoteConvertText')}</Notebook.SectionTitle>
              <AiReadinessNotice state={conversion.readiness} />
            </>
          )}
        </WorkspaceSurface.ContextDialogBody>
      </DialogPopup>
    </Dialog>
  );
}

/** Exposes the conversion action with the same pointer and keyboard help as other actions. */
function MessageConversionButton({ model }: { model: MessageActionsModel }) {
  if (!model.conversion.available) return null;

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="sm"
            variant="ghost"
            disabled={
              !model.active ||
              model.blocked ||
              !!model.draft.mode ||
              model.conversion.readiness !== 'ready' ||
              model.conversion.blocked ||
              model.conversion.mutation.isPending
            }
            onClick={model.conversion.convert}
          />
        }
      >
        <ConvertToTextIcon size={16} aria-hidden="true" />
        <Notebook.ActionLabel>{model.t('NoteConvertText')}</Notebook.ActionLabel>
      </TooltipTrigger>
      <TooltipPopup role="tooltip">{model.t('NoteConvertText')}</TooltipPopup>
    </Tooltip>
  );
}

function MessageArchiveButton({ model }: { model: MessageActionsModel }) {
  const archive = useItemArchive(model.message.noteId, {
    kind: 'message',
    id: model.message.id
  });

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="sm"
            variant="ghost"
            disabled={archive.pending || model.blocked || !!model.draft.mode}
            onClick={() => archive.change(true)}
          />
        }
      >
        <ArchiveIcon size={16} aria-hidden="true" />
        <Notebook.ActionLabel>{model.t('NoteArchive')}</Notebook.ActionLabel>
      </TooltipTrigger>
      <TooltipPopup>{model.t('NoteArchive')}</TooltipPopup>
    </Tooltip>
  );
}

function MessageActionButton({
  model,
  mode,
  label,
  icon,
  disabled = false
}: {
  model: MessageActionsModel;
  mode: Parameters<MessageActionsModel['open']>[0];
  label: StaticMessageKey;
  icon: ReactNode;
  disabled?: boolean;
}) {
  const help: Partial<Record<NonNullable<MessageActionsModel['draft']['mode']>, StaticMessageKey>> =
    {
      edit: 'NoteEditHelp',
      improve: 'NoteImproveHelp',
      summarize: 'NoteSummarizeHelp',
      instruction: 'NoteCustomTransformHelp',
      activate: 'NoteActivateHelp'
    };

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="sm"
            variant="ghost"
            disabled={
              disabled ||
              model.blocked ||
              !!model.draft.mode ||
              (mode !== 'edit' && mode !== 'activate' && model.readiness !== 'ready')
            }
            onClick={() => model.open(mode)}
          />
        }
      >
        {icon}
        <Notebook.ActionLabel>{model.t(label)}</Notebook.ActionLabel>
      </TooltipTrigger>
      <TooltipPopup>{model.t(help[mode] ?? label)}</TooltipPopup>
    </Tooltip>
  );
}

function MessageEditDialog({ model }: { model: MessageActionsModel }) {
  const { draft, t, patch } = model;
  const labels = {
    edit: 'NoteEditNote',
    improve: 'NoteImprove',
    summarize: 'NoteSummarize',
    instruction: 'NoteCustomTransform',
    activate: 'NoteUseVersion',
    ask: 'NoteAsk',
    answer: 'NoteReply'
  } as const;

  return (
    <Dialog
      open={!!draft.mode && draft.mode !== 'edit'}
      onOpenChange={(open) => {
        if (!open && !draft.attempt) patch({ mode: undefined });
      }}
    >
      <DialogPopup
        closeLabel={t('Close')}
        variant="workspace-context"
        showCloseButton={!draft.attempt}
        finalFocus={model.launcher}
        initialFocus={() =>
          model.editor.current?.querySelector<HTMLElement>('[contenteditable="true"], textarea') ??
          model.editor.current?.querySelector<HTMLElement>('button:not(:disabled)') ??
          null
        }
      >
        <DialogHeading
          title={<> {t(draft.mode ? labels[draft.mode] : 'NoteItemActions')} </>}
          description={
            <>
              {t(
                draft.mode === 'edit'
                  ? 'NoteEditHelp'
                  : draft.mode === 'activate'
                    ? 'NoteActivateHelp'
                    : messageScope(draft.mode)
              )}
              {' · '}
              {t('ReaderVersion')} {String(draft.targetNumber ?? '')}
            </>
          }
        />
        <WorkspaceSurface.ContextDialogBody>
          {draft.mode && draft.mode !== 'edit' && draft.mode !== 'activate' && (
            <AiReadinessNotice state={model.readiness} />
          )}
          <MessageEditor model={model} />
          <MessageRecovery model={model} />
        </WorkspaceSurface.ContextDialogBody>
      </DialogPopup>
    </Dialog>
  );
}

function MessageEditor({ model }: { model: MessageActionsModel }) {
  const { t, draft, editor, patch, submit } = model;
  const submission = useDictationSubmission();

  return (
    <>
      <Notebook.ItemEditor ref={editor} aria-label={t('NoteItemActions')}>
        {draft.mode !== 'edit' && (
          <Notebook.TargetPreview>{draft.targetText}</Notebook.TargetPreview>
        )}
        {(draft.mode === 'instruction' || draft.mode === 'ask') && (
          <DictationSubmissionScope value={submission.scope}>
            <DictationTextarea
              targetKey={`${model.message.id}:${draft.targetVersionId}:${draft.mode}`}
              aria-label={t('NoteInstructions')}
              maxLength={draft.mode === 'instruction' ? 4000 : 100000}
              value={draft.instruction}
              disabled={!!draft.attempt}
              onValueChange={(instruction) => patch({ instruction })}
            />
          </DictationSubmissionScope>
        )}
        <Notebook.Actions>
          <Button
            size="sm"
            disabled={submission.blocked || messageActionDisabled(model)}
            onClick={() => {
              if (!submission.isBlocked()) submit();
            }}
          >
            {t(messageActionLabel(draft.mode))}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!!draft.attempt}
            onClick={() => patch({ mode: undefined })}
          >
            {t('NoteCancel')}
          </Button>
        </Notebook.Actions>
      </Notebook.ItemEditor>
    </>
  );
}

function MessageRecovery({ model }: { model: MessageActionsModel }) {
  const { t, draft, execute } = model;

  return (
    <>
      {draft.pending && <Loading label={t('NoteSaving')} />}
      {draft.error && (
        <NoteError
          error={draft.error}
          retry={
            draft.attempt?.askInput && !draft.pending && model.readiness === 'ready'
              ? () => void execute(draft.attempt!)
              : undefined
          }
        />
      )}
      {draft.attempt && !draft.pending && <MessageAttemptRecovery model={model} />}
    </>
  );
}

function MessageAttemptRecovery({ model }: { model: MessageActionsModel }) {
  const { t, draft, execute, review, patch } = model;

  if (!draft.attempt) return null;

  return (
    <Notebook.ActionRecovery>
      <p>{t(draft.attempt.askInput ? 'NoteAskRetryHelp' : 'NoteItemActionUncertain')}</p>
      {!draft.error && draft.attempt.askInput && (
        <Button
          size="sm"
          disabled={model.readiness !== 'ready'}
          onClick={() => void execute(draft.attempt!)}
        >
          {t('NoteRetryAsk')}
        </Button>
      )}
      <Button size="sm" variant="outline" onClick={review}>
        {t('LibraryRefresh')}
      </Button>
      <MessageEditConflict model={model} />
      {(draft.reviewed ||
        (draft.error !== undefined && toStudyError(draft.error).kind === 'invalid_input')) && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            patch({ attempt: undefined, error: undefined, mode: undefined, reviewed: false })
          }
        >
          {t('NoteReviewedHistory')}
        </Button>
      )}
    </Notebook.ActionRecovery>
  );
}

function MessageEditConflict({ model }: { model: MessageActionsModel }) {
  const { draft, t } = model;

  if (
    !draft.reviewedEditBase ||
    draft.error === undefined ||
    toStudyError(draft.error).kind !== 'invalid_input'
  )
    return null;

  return (
    <>
      <p>{t('NoteEditConflictHelp')}</p>
      <Notebook.TargetPreview>{draft.reviewedEditBase.targetText}</Notebook.TargetPreview>
      <Button size="sm" variant="outline" onClick={model.editLatest}>
        {t('NoteEditLatest')}
      </Button>
    </>
  );
}

function messageActionDisabled({
  draft,
  blocked,
  selection,
  readiness: modelReadiness
}: MessageActionsModel) {
  if (blocked || (draft.mode !== 'edit' && draft.mode !== 'activate' && modelReadiness !== 'ready'))
    return true;

  if (draft.mode === 'edit') return !draft.text.trim();

  if (draft.mode === 'instruction') return !draft.instruction.trim();

  if (draft.mode === 'ask') return !draft.instruction.trim() || !selection.data;

  return false;
}

function messageScope(mode: MessageActionsModel['draft']['mode']) {
  if (mode === 'ask') return 'NoteItemAskScope';

  if (mode === 'answer') return 'NoteItemReanswerScope';

  return 'NoteItemTransformScope';
}

function messageActionLabel(mode: MessageActionsModel['draft']['mode']) {
  if (mode === 'edit') return 'NoteSaveNote';

  if (mode === 'ask') return 'NoteAsk';

  return 'NoteApplyAction';
}
