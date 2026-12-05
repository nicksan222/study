import { NoteMode } from '@study/contracts';
import type { PublishReplyInput, ReplySnapshot, RunPreferences, VersionId } from '@study/contracts';
import { text } from '@study/localization';

import type { NoteRow, ReplyRequestRow } from '../note-authoring.repository.ts';
import type { ReplyTargetRow, ReplyVersionRow } from '../note-reply.repository.ts';

export function matchesRequest(snapshot: ReplySnapshot, row: ReplyRequestRow): boolean {
  return (
    snapshot.requestId === row.request_id &&
    snapshot.noteId === row.note_id &&
    snapshot.versionId === row.version_id
  );
}

function validAnswerGeneration(
  version: ReplyVersionRow,
  snapshot: ReplySnapshot,
  role: ReplyTargetRow['role']
): boolean {
  if (version.origin !== 'answer' || role === 'assistant') return true;

  return role === 'user' && version.based_on === snapshot.generation?.questionVersionId;
}

export function generationMatches(
  version: ReplyVersionRow,
  snapshot: ReplySnapshot,
  role: ReplyTargetRow['role']
): boolean {
  return (
    validAnswerGeneration(version, snapshot, role) &&
    version.origin === (snapshot.generation?.origin ?? 'answer') &&
    version.instruction ===
      (snapshot.generation?.origin === 'instruction' ? snapshot.generation.instruction : null)
  );
}

export function isAnswerTarget(
  message: ReplyTargetRow | undefined,
  questionVersionId?: VersionId
): message is ReplyTargetRow {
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
  target: ReplyTargetRow,
  version: ReplyVersionRow,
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
  target: ReplyTargetRow | undefined,
  version: ReplyVersionRow | undefined,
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
