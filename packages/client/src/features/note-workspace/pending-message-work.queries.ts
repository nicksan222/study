import type {
  ChatMessage,
  MessageId,
  MessageVersion,
  NoteId,
  RewriteMessageInput,
  VersionId
} from '@study/server/api';
import { useMutation, useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useModelRequest } from '#client/lib/model-request.ts';

import { reanswerNote, rewriteNote } from './note-workspace.queries';

export type MessageWorkTarget = {
  noteId: NoteId;
  messageId: MessageId;
  versionId: VersionId;
};

/** Which request wrote a version, or why that is unknown. */
export function useReplyProvenance({ noteId, messageId, versionId }: MessageWorkTarget) {
  const provenance = useQuery(
    orpc.notes.replyVersion.queryOptions({ input: { noteId, messageId, versionId } })
  );

  return { provenance, receipt: provenance.isError ? undefined : provenance.data };
}

/**
 * Repeats the work of a version that was never written. The server drops that version and starts
 * again from the one it was based on. A failed conversion and the answer to a question keep their
 * own controls.
 */
export function useWorkRetry(message: ChatMessage, version: MessageVersion) {
  const { t } = useI18n();
  const { readiness, request } = useModelRequest('medium');
  const send = repeatRequest(message, version);
  const mutation = useMutation({ mutationFn: async () => send?.() });
  const { run } = request(() => mutation.mutate());

  return {
    readiness,
    error: mutation.error,
    retry: send && {
      label: t('Retry'),
      disabled: readiness !== 'ready' || mutation.isPending || mutation.isSuccess,
      onClick: run
    }
  };
}

function repeatRequest(message: ChatMessage, version: MessageVersion) {
  const { origin, instruction } = version;

  if (version.id !== message.activeVersionId) return undefined;

  if (origin === 'answer' && message.role === 'assistant') return () => reanswerNote(message.id);

  return isRewrite(origin)
    ? () => rewriteNote({ messageId: message.id, origin, instruction: instruction ?? undefined })
    : undefined;
}

function isRewrite(origin: MessageVersion['origin']): origin is RewriteMessageInput['origin'] {
  return origin === 'improve' || origin === 'summarize' || origin === 'instruction';
}
