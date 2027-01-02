import { StudyError } from '@study/server/api';
import type { NoteId, MessageId, VersionId, ChatMessage } from '@study/server/api';
import { useQuery } from '@tanstack/react-query';
import { useRef } from 'react';

import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { orpc, toStudyError } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { localFamily, useLocalCell } from '#client/lib/local-state.ts';

import { useMessageConversion } from './conversion.queries';
import type { EditPosition } from './edit-position';
import {
  activateVersion,
  ask,
  editNote,
  reanswerNote,
  rewriteNote
} from './note-workspace.queries';
import type { AskInput } from './note-workspace.queries';

type Message = ChatMessage;

type Action = 'edit' | 'ask' | 'answer' | 'improve' | 'summarize' | 'instruction' | 'activate';

function requiresAi(action: Action) {
  return action !== 'edit' && action !== 'activate';
}

/**
 * Whether a failed action certainly changed nothing: it never left, or the server turned it down.
 * An edit or question whose base changed stays submitted, because its recovery compares the
 * submitted text with the saved one.
 */
function refused(action: Action, error: unknown, sent: boolean) {
  const { kind } = toStudyError(error);

  if (kind === 'invalid_input') return action !== 'edit' && action !== 'ask';

  if (!sent) return true;

  switch (kind) {
    case 'auth':
    case 'config':
    case 'model_unavailable':
    case 'rate_limited':
    case 'unsupported':
    case 'not_found':
      return true;
    default:
      return false;
  }
}

type Attempt = {
  action: Action;
  versionId: VersionId;
  text: string;
  instruction: string;
  askInput?: AskInput;
};

type EditDraft = {
  position?: EditPosition;
  targetVersionId: VersionId;
  targetText: string;
  targetNumber?: bigint;
  text: string;
};

type State = {
  position?: EditPosition;
  pausedEdit?: EditDraft;
  reviewedEditBase?: Omit<EditDraft, 'text'>;
  targetVersionId?: VersionId;
  targetText?: string;
  targetNumber?: bigint;
  mode?: Action;
  text: string;
  instruction: string;
  attempt?: Attempt;
  pending?: boolean;
  error?: unknown;
  requestId?: string;
  reviewed?: boolean;
};

const actionDraft = localFamily((_key: string): State => ({ text: '', instruction: '' }));

export const messageActionDraft = (noteId: NoteId, messageId: MessageId) =>
  actionDraft(`${noteId}:${messageId}`);

/** Coordinates version-scoped edits, generation attempts and conversion controls. */
export function useMessageActions({
  message,
  versionId,
  onActive
}: {
  message: Message;
  versionId: VersionId;
  onActive: () => void;
}) {
  const { t, locale } = useI18n();
  const readiness = useAiReadiness('medium');
  const conversion = useMessageConversion(message, versionId);
  const cell = messageActionDraft(message.noteId, message.id);
  const draft = useLocalCell(cell);
  const editor = useRef<HTMLElement>(null);
  const origin = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLElement | null>(null);
  const patch = (value: Partial<State>) => cell.update((previous) => ({ ...previous, ...value }));
  const selection = useQuery(
    orpc.notes.noteSelection.queryOptions({ input: { noteId: message.noteId } })
  );
  const version = message.versions.find((item) => item.id === versionId);
  const active = versionId === message.activeVersionId;
  const blocked = !!draft.attempt || !!draft.pending || version?.status !== 'complete';

  async function runAttempt(attempt: Attempt, sending: () => void) {
    let requestId: string | undefined;

    if (attempt.action === 'ask') {
      sending();
      requestId = (await ask(attempt.askInput!)).requestId;
    } else {
      // These APIs target a message's active version, never a historical version.
      const latest = await orpc.notes.message.call({ id: message.id });

      if (attempt.action !== 'activate' && latest.activeVersionId !== attempt.versionId)
        throw new StudyError('invalid_input', 'Active message version changed');

      sending();

      if (attempt.action === 'edit') await editNote({ messageId: message.id, text: attempt.text });
      else if (attempt.action === 'activate')
        await activateVersion({ messageId: message.id, versionId: attempt.versionId });
      else if (attempt.action === 'answer') requestId = (await reanswerNote(message.id)).requestId;
      else
        requestId = (
          await rewriteNote({
            messageId: message.id,
            origin: attempt.action,
            instruction: attempt.action === 'instruction' ? attempt.instruction : undefined
          })
        ).requestId;
    }

    return requestId;
  }

  async function execute(attempt: Attempt) {
    if (cell.get().pending || (requiresAi(attempt.action) && readiness !== 'ready')) return;

    // Resending an unconfirmed request cannot settle whether its first delivery was accepted.
    const unconfirmed = cell.get().attempt === attempt;
    let sent = false;

    patch({
      pending: true,
      attempt,
      error: undefined,
      reviewed: false,
      reviewedEditBase: undefined
    });

    try {
      const requestId = await runAttempt(attempt, () => {
        sent = true;
      });

      patch({
        attempt: undefined,
        mode: undefined,
        requestId,
        error: undefined,
        ...(attempt.action === 'edit' ? { pausedEdit: undefined } : {})
      });

      if (attempt.action === 'activate') onActive();
    } catch (error) {
      patch({
        error,
        ...(!unconfirmed && refused(attempt.action, error, sent) ? { attempt: undefined } : {})
      });
    } finally {
      patch({ pending: false });
    }
  }

  function open(mode: Action) {
    if (!blocked) {
      launcher.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      patch({
        mode,
        position: undefined,
        targetVersionId: versionId,
        targetText: version?.text ?? '',
        targetNumber: version?.number,
        text: version?.text ?? '',
        instruction: '',
        requestId: undefined,
        error: undefined,
        ...(mode === 'edit' ? draft.pausedEdit : {})
      });
    }
  }

  function editSnapshot(): EditDraft {
    return {
      targetVersionId: draft.targetVersionId ?? versionId,
      targetText: draft.targetText ?? version?.text ?? '',
      targetNumber: draft.targetNumber,
      text: draft.text,
      position: draft.position
    };
  }

  /** Closes the action dialog, unless the outcome of its request is still unconfirmed. */
  function dismiss() {
    if (!draft.attempt) patch({ mode: undefined, error: undefined });
  }

  function pauseEdit(position?: EditPosition) {
    if (!draft.attempt)
      patch({
        mode: undefined,
        position,
        pausedEdit: { ...editSnapshot(), position },
        error: undefined
      });
  }

  function discardEdit() {
    if (!draft.attempt)
      patch({ mode: undefined, pausedEdit: undefined, position: undefined, error: undefined });
  }

  function prepareQuotedAsk(attempt: Attempt): AskInput | undefined {
    if (!selection.data || !draft.instruction.trim()) return undefined;

    return {
      noteId: message.noteId,
      threadRoot: message.threadRoot ?? undefined,
      expectedSelectionRevision: selection.data.revision,
      intentKey: crypto.randomUUID(),
      text: draft.instruction,
      instruction: JSON.stringify({
        targetMessageId: String(message.id),
        targetVersionId: String(attempt.versionId),
        targetText: draft.targetText
      }),
      preferences: { language: locale }
    };
  }

  function submit() {
    if (!draft.mode || !version || blocked) return;

    if (requiresAi(draft.mode) && readiness !== 'ready') return;

    const attempt: Attempt = {
      action: draft.mode,
      versionId: draft.targetVersionId ?? versionId,
      text: draft.text,
      instruction: draft.instruction
    };

    if (draft.mode === 'ask') {
      attempt.askInput = prepareQuotedAsk(attempt);

      if (!attempt.askInput) return;
    }

    if (draft.mode === 'edit') patch({ pausedEdit: editSnapshot() });

    void execute(attempt);
  }

  function editLatest() {
    if (
      !draft.reviewed ||
      !draft.reviewedEditBase ||
      draft.pending ||
      draft.attempt?.action !== 'edit'
    )
      return;

    patch({
      ...draft.reviewedEditBase,
      text: draft.attempt?.text ?? draft.text,
      mode: 'edit',
      attempt: undefined,
      pausedEdit: undefined,
      error: undefined,
      reviewed: false,
      reviewedEditBase: undefined
    });
  }

  async function review() {
    try {
      const latest = await orpc.notes.message.call({ id: message.id });
      const current = latest.versions.find((item) => item.id === latest.activeVersionId);

      patch({
        reviewed: true,
        reviewedEditBase:
          draft.attempt?.action === 'edit' && current
            ? {
                targetVersionId: current.id,
                targetNumber: current.number,
                targetText: current.text
              }
            : undefined
      });
    } catch (error) {
      patch({ error, reviewed: false });
    }
  }

  return {
    message,
    versionId,
    conversion,
    readiness,
    t,
    draft,
    editor,
    origin,
    launcher,
    patch,
    selection,
    active,
    blocked,
    execute,
    open,
    submit,
    dismiss,
    pauseEdit,
    discardEdit,
    editLatest,
    review
  };
}
