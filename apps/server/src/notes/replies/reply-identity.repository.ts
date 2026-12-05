import { text } from '@study/localization';

import type { note_reply_requests } from '#core/database/index';
import { and, eq, message_versions, messages } from '#core/database/index';

import type { VersionId } from '../../api/ids.ts';
import type { PublishReplyInput } from '../dto/reply-inputs.dto.ts';
import type { RunPreferences } from '../entities/note-context.entity.ts';
import { NoteMode } from '../entities/note-mode.entity.ts';
import type { ReplyRequest, ReplySnapshot } from '../entities/reply.entity.ts';
import type { MessageRow, NoteRow, VersionRow } from '../notes.types.ts';

/** Joins a reply request's target version to the message and note that own it. */
export function replyTargetPredicate(input: Omit<ReplyRequest, 'requestId'>) {
  return and(
    eq(message_versions.id, input.versionId),
    eq(messages.id, input.messageId),
    eq(messages.note_id, input.noteId)
  );
}

export function matchesRequest(
  snapshot: ReplySnapshot,
  row: typeof note_reply_requests.$inferSelect
): boolean {
  return (
    snapshot.requestId === row.request_id &&
    snapshot.noteId === row.note_id &&
    snapshot.versionId === row.version_id
  );
}

function validAnswerGeneration(
  version: VersionRow,
  snapshot: ReplySnapshot,
  role: MessageRow['role']
): boolean {
  if (version.origin !== 'answer' || role === 'assistant') return true;

  return role === 'user' && version.based_on === snapshot.generation?.questionVersionId;
}

export function generationMatches(
  version: VersionRow,
  snapshot: ReplySnapshot,
  role: MessageRow['role']
): boolean {
  return (
    validAnswerGeneration(version, snapshot, role) &&
    version.origin === (snapshot.generation?.origin ?? 'answer') &&
    version.instruction ===
      (snapshot.generation?.origin === 'instruction' ? snapshot.generation.instruction : null)
  );
}

export function isAnswerTarget(
  message: MessageRow | undefined,
  questionVersionId?: VersionId
): message is MessageRow {
  if (!message) return false;

  if (questionVersionId)
    return message.role === 'user' && message.active_version_id === questionVersionId;

  return message.role === 'assistant' && message.reply_to !== null;
}

/** Answers to questions publish the question above the answer. */
export function answerPublicationText(
  snapshot: ReplySnapshot,
  input: PublishReplyInput & { language?: RunPreferences['language'] }
): string {
  if (!snapshot.generation?.questionVersionId) return input.text;

  const language = snapshot.context?.preferences.language ?? input.language ?? 'english';

  return `**${text(language, 'NoteQuestion')}**\n\n${snapshot.messages.at(-1)!.text}\n\n**${text(language, 'NoteAnswer')}**\n\n${input.text}`;
}

/** Questions and conversions retain their original selection until publication. */
export function keepsOriginalSelection(
  target: { questionVersionId?: unknown; conversion?: unknown } | undefined
): boolean {
  return (
    target !== undefined &&
    (target.questionVersionId !== undefined || target.conversion !== undefined)
  );
}

/** Captured and conversion replies survive unrelated edits; uncaptured ones stay fenced. */
export function replyContextMatches(snapshot: ReplySnapshot, note: NoteRow): boolean {
  return (
    snapshot.context !== undefined ||
    snapshot.generation?.conversion !== undefined ||
    note.context_revision === snapshot.contextRevision
  );
}

/** Matches either the captured conversion parent or the expected reply selection. */
export function replyVersionSelection(
  target: MessageRow,
  version: VersionRow,
  snapshot: ReplySnapshot
): boolean {
  if (snapshot.generation?.conversion)
    return version.based_on === snapshot.generation.conversion.baseVersionId;

  return (
    target.active_version_id === (snapshot.generation?.questionVersionId ?? snapshot.versionId)
  );
}

/** Requires an active generation version that still belongs to the captured note and selection. */
export function replySelectionMatches(
  target: MessageRow | undefined,
  version: VersionRow | undefined,
  result: ReplySnapshot
): boolean {
  if (!target || !version) return false;

  return (
    target.note_id === result.noteId &&
    version.message_id === result.messageId &&
    (version.status === 'pending' || version.status === 'writing') &&
    replyVersionSelection(target, version, result)
  );
}

/** Ungrounded chat and faithful conversions preserve bracketed text without invented citations. */
export function allowsLiteralReferences(
  snapshot: ReplySnapshot,
  mode: NoteMode | undefined
): boolean {
  return mode === NoteMode.Assistant || snapshot.generation?.conversion !== undefined;
}
