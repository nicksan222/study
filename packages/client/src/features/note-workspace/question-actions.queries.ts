import { isRetryable } from '@study/server/api';
import type { VersionId, ChatMessage, Execution } from '@study/server/api';
import { useQuery, useMutation, skipToken } from '@tanstack/react-query';

import { orpc, toStudyError } from '#client/lib/api/index.ts';
import { useModelRequest } from '#client/lib/model-request.ts';

import { workStopped } from './work-state';

/** Shares version-bound question mutations and polls only active answer executions. */
export function useQuestionActions(message: ChatMessage, versionId: VersionId) {
  const { readiness, request } = useModelRequest('medium');
  const target = { messageId: message.id, expectedActiveVersionId: versionId };
  const answerOperation = useMutation(orpc.notes.answerQuestion.mutationOptions());
  const markOperation = useMutation(orpc.notes.setMessageKind.mutationOptions());
  const restore = useAnswerRestore(message);
  const answer = {
    ...answerOperation,
    mutate: () => {
      answerOperation.mutate(questionAnswerTarget(message, versionId));
    }
  };
  const mark = {
    ...markOperation,
    variables: markOperation.variables?.kind,
    mutate: (kind: 'note' | 'question') => {
      markOperation.mutate({ ...target, kind });
    }
  };
  const state = questionActionState(
    message,
    versionId,
    [answer, mark, restore].some((action) => action.isPending)
  );
  const execution = useAnswerExecution(state.question?.answerRequestId);
  const canRetry = answerExecutionRetryable(execution.data);
  const answerState = questionAnswerState(message, state.question, canRetry);
  const blocked = state.blocked || answerState.answering;
  const error = [answer.error, mark.error, restore.error].find((value) => value != null);
  const submitAnswer = request(() => {
    mark.reset();
    restore.reset();
    answer.mutate();
  });
  const submitMark = request(() => {
    answer.reset();
    restore.reset();
    mark.mutate(state.isQuestion ? 'note' : 'question');
  }, !state.isQuestion);
  const retryNeedsAi = questionRetryNeedsAi(answer, mark);
  const retry = questionErrorRetryable(blocked || (retryNeedsAi && readiness !== 'ready'), error)
    ? () => retryQuestionAction({ answer, mark, restore })
    : undefined;

  return {
    answer,
    readiness,
    mark,
    restore,
    canRetry,
    execution,
    ...state,
    blocked,
    ...answerState,
    error,
    submitAnswer,
    submitMark,
    failure: state.isQuestion ? answerExecutionFailure(execution.data) : undefined,
    stopped: state.isQuestion && workStopped(execution.data),
    retry
  };
}

/** Brings back the archived answer of a question. */
function useAnswerRestore(message: ChatMessage) {
  const operation = useMutation(orpc.notes.setItemArchived.mutationOptions());

  return {
    ...operation,
    mutate: () => {
      const id = message.question?.answerMessageId;

      if (id)
        operation.mutate({
          noteId: message.noteId,
          target: { kind: 'message', id },
          archived: false
        });
    }
  };
}

/** The latest execution that writes the requested answer. */
function useAnswerExecution(requestId: string | null | undefined) {
  const page = useQuery(
    orpc.workflows.executions.queryOptions({
      input: requestId ? { correlationId: requestId, limit: 30 } : skipToken
    })
  );

  return { ...page, data: page.data?.items[0] };
}

function questionAnswerTarget(message: ChatMessage, versionId: VersionId) {
  return {
    messageId: message.id,
    expectedActiveVersionId: message.question?.versionId ?? versionId
  };
}

function questionAnswerState(
  message: ChatMessage,
  question: ChatMessage['question'],
  canRetry: boolean
) {
  const answerVersion = message.versions.find(
    (version) => version.id === question?.answerVersionId
  );
  const inPlaceAnswer = question?.answerMessageId === message.id;
  const answering =
    inPlaceAnswer && !!answerVersion && answerVersion.status !== 'complete' && !canRetry;

  const needsAnswer = question?.kind === 'question' && (canRetry || !question.answerMessageId);

  return { answerVersion, inPlaceAnswer, answering, needsAnswer };
}

/** Retries the failed operation with its original version and classification intent. */
function retryQuestionAction({
  answer,
  mark,
  restore
}: Pick<ReturnType<typeof useQuestionActions>, 'answer' | 'mark' | 'restore'>): void {
  if (answer.error) answer.mutate();
  else if (mark.error && mark.variables) mark.mutate(mark.variables);
  else if (restore.error) restore.mutate();
}

/** Limits question controls to complete current content while a mutation owns submission. */
function questionActionState(message: ChatMessage, versionId: VersionId, pending: boolean) {
  const question =
    message.question?.versionId === versionId || message.question?.answerVersionId === versionId
      ? message.question
      : undefined;
  const version = message.versions.find((item) => item.id === versionId);

  return {
    question,
    isQuestion: question?.kind === 'question',
    blocked: pending || versionId !== message.activeVersionId || version?.status !== 'complete'
  };
}

/** Exposes retry only for transient failures on an available question version. */
function questionErrorRetryable(blocked: boolean, error: unknown) {
  return !blocked && !!error && isRetryable(toStudyError(error).kind);
}

function questionRetryNeedsAi(
  answer: { error: unknown },
  mark: { error: unknown; variables?: 'note' | 'question' }
) {
  return !!answer.error || (!!mark.error && mark.variables === 'question');
}

function answerExecutionFailure(execution: Execution | undefined) {
  return execution?.outcome === 'failure' ? { kind: execution.failureKind } : undefined;
}

function answerExecutionRetryable(execution: Execution | undefined) {
  return execution?.outcome === 'failure' || execution?.status === 'cancelled';
}
