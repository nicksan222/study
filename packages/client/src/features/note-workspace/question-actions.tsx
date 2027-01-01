import { AnswerQuestionIcon, HelpIcon, InsertAnswerIcon, SaveAnswerIcon } from '@study/icons';
import type { StaticMessageKey } from '@study/localization';
import type { VersionId, ChatMessage } from '@study/server/api';
import { IconButton, Notebook, Tooltip, TooltipTrigger, TooltipPopup } from '@study/ui';
import type { ReactNode } from 'react';

import { needsAiSettings } from '#client/lib/ai-failure.tsx';
import { AiReadinessNotice } from '#client/lib/ai-readiness-notice.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

import { jumpToNotebookTarget, notebookTargetId } from './notebook-index';
import { PendingMessageWork } from './pending-message-work';
import { useQuestionActions } from './question-actions.queries';
import { NoteReadError, NoteError, StoppedWork, WorkFailure } from './status';

type Model = ReturnType<typeof useQuestionActions>;

/** Explicit question controls always target the version the learner is reading. */
export function QuestionActions({
  message,
  versionId,
  children
}: {
  message: ChatMessage;
  versionId: VersionId;
  children: (questionActions: ReactNode) => ReactNode;
}) {
  const model = useQuestionActions(message, versionId);

  if (message.role !== 'user' || message.format === 'document') return children(null);

  return (
    <>
      {children(
        <>
          <QuestionResponse model={model} message={message} />
          <QuestionKindAction model={model} />
        </>
      )}
      {model.answering && model.answerVersion && (
        <PendingMessageWork message={message} version={model.answerVersion} />
      )}
      {model.needsAnswer && !settingsOffered(model) && (
        <AiReadinessNotice tier="medium" state={model.readiness} />
      )}
      <QuestionFeedback model={model} />
    </>
  );
}

/** The failed answer already leads to the same Settings as the readiness notice would. */
function settingsOffered({ readiness, failure }: Model) {
  return readiness === 'setup' && needsAiSettings(failure?.kind);
}

function QuestionResponse({ model, message }: { model: Model; message: ChatMessage }) {
  const { t } = useI18n();

  if (
    !model.isQuestion ||
    model.answering ||
    (model.inPlaceAnswer && model.answerVersion?.status === 'complete')
  )
    return null;

  return (
    <>
      {model.canRetry ? (
        <QuestionToolbarButton
          label={t('NoteRetryAnswer')}
          disabled={model.blocked || model.submitAnswer.disabled}
          reason={model.submitAnswer.reason}
          popup={model.submitAnswer.popup}
          onClick={model.submitAnswer.run}
        >
          <AnswerQuestionIcon size={15} aria-hidden="true" />
        </QuestionToolbarButton>
      ) : (
        <QuestionAnswer model={model} message={message} />
      )}
    </>
  );
}

function QuestionKindAction({ model }: { model: Model }) {
  const { t } = useI18n();
  const label = t(model.isQuestion ? 'NoteMarkAsNote' : 'NoteMarkAsQuestion');

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <IconButton
            size="icon-sm"
            variant="ghost"
            label={label}
            disabled={model.blocked || model.submitMark.disabled}
            aria-haspopup={model.submitMark.popup}
            onClick={model.submitMark.run}
          />
        }
      >
        {model.isQuestion ? (
          <SaveAnswerIcon size={16} aria-hidden="true" />
        ) : (
          <HelpIcon size={16} aria-hidden="true" />
        )}
        <Notebook.ActionLabel>{label}</Notebook.ActionLabel>
      </TooltipTrigger>
      <TooltipPopup>
        {model.isQuestion ? label : t(model.submitMark.reason ?? 'NoteMarkAsQuestionHelp')}
      </TooltipPopup>
    </Tooltip>
  );
}

/** Restores archived answers or navigates to their authoritative persisted identity. */
function QuestionAnswer({ model, message }: { model: Model; message: ChatMessage }) {
  const { t } = useI18n();

  if (!model.isQuestion) return null;

  const answerId = model.question?.answerMessageId;

  if (answerId)
    return (
      <QuestionToolbarButton
        label={t(model.question?.answerArchived ? 'NoteRestoreAnswer' : 'NoteViewAnswer')}
        disabled={model.restore.isPending}
        onClick={() => {
          if (model.question?.answerArchived) model.restore.mutate();
          else jumpToNotebookTarget(notebookTargetId(message.noteId, 'message', answerId));
        }}
      >
        <InsertAnswerIcon size={15} aria-hidden="true" />
      </QuestionToolbarButton>
    );

  return (
    <QuestionToolbarButton
      label={t(model.answer.isPending ? 'NoteRequestingAnswer' : 'NoteAnswerQuestion')}
      disabled={model.blocked || model.submitAnswer.disabled}
      reason={model.submitAnswer.reason}
      popup={model.submitAnswer.popup}
      onClick={model.submitAnswer.run}
    >
      <AnswerQuestionIcon size={15} aria-hidden="true" />
    </QuestionToolbarButton>
  );
}

function QuestionToolbarButton({
  label,
  disabled,
  reason,
  popup,
  onClick,
  children
}: {
  label: string;
  disabled: boolean;
  reason?: StaticMessageKey;
  popup?: 'dialog';
  onClick: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <IconButton
            size="icon-sm"
            variant="ghost"
            label={label}
            disabled={disabled}
            aria-haspopup={popup}
            onClick={onClick}
          />
        }
      >
        {children}
        <Notebook.ActionLabel>{label}</Notebook.ActionLabel>
      </TooltipTrigger>
      <TooltipPopup>{reason ? t(reason) : label}</TooltipPopup>
    </Tooltip>
  );
}

/** An answer that failed or was stopped, with the same retry as the question's toolbar. */
function QuestionAnswerEnded({ model }: { model: Model }) {
  const { t } = useI18n();
  const retry = {
    label: t('Retry'),
    disabled: model.blocked || model.readiness !== 'ready',
    onClick: model.submitAnswer.run
  };

  if (model.stopped) return <StoppedWork retry={retry} />;

  return model.failure && <WorkFailure work="answer" kind={model.failure.kind} retry={retry} />;
}

/** Keeps read failures and retriable mutations beside the question they affect. */
function QuestionFeedback({ model }: { model: Model }) {
  return (
    <>
      {model.execution.error && (
        <NoteReadError error={model.execution.error} retry={() => void model.execution.refetch()} />
      )}
      <QuestionAnswerEnded model={model} />
      {model.error && <NoteError error={model.error} retry={model.retry} />}
    </>
  );
}
