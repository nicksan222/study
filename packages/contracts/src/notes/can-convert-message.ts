import type { VersionId } from '../ids.ts';
import type { ChatMessage } from './entities/chat-message.entity.ts';

export type ConversionInputKind = 'text' | 'pdf';

/** Eligibility is shared by saved-message scheduling and the chat controls. */
export function canConvertMessage(
  message: Pick<ChatMessage, 'role' | 'parts' | 'versions'>,
  versionId: VersionId,
  supportedInputs: readonly ConversionInputKind[]
): boolean {
  const version = message.versions.find((version) => version.id === versionId);

  return (
    message.role === 'user' &&
    ((supportedInputs.includes('text') && !!version?.text.trim()) ||
      (supportedInputs.includes('pdf') &&
        message.parts.some((part) => part.sourceKind === 'pdf' && part.sourceId !== null)))
  );
}
