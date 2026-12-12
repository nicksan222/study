import type { ChatMessage, VersionId } from '@study/server/api';

/** A generated heading belongs only to the exact content version it names. */
export function messageSectionTitle(
  message: ChatMessage,
  versionId: VersionId | null = message.activeVersionId
) {
  return message.sectionTitle?.versionId === versionId ? message.sectionTitle.title : undefined;
}

/** Untitled entries are named by their kind. */
export const messageFallbackKey = (message: ChatMessage) =>
  message.format === 'document'
    ? 'NoteNewPage'
    : message.role === 'assistant'
      ? 'NoteReply'
      : 'NoteNote';
