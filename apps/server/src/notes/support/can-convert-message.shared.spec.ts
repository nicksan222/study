import { describe, expect, it } from 'vite-plus/test';

import type { PartId, SourceId, VersionId } from '../../api/ids.ts';
import type { ChatMessage } from '../entities/chat-message.entity.ts';
import { canConvertMessage } from './can-convert-message.shared.ts';

const versionId = 1n as VersionId;

function message(
  overrides: Partial<Pick<ChatMessage, 'role' | 'parts'>> & { text?: string }
): Pick<ChatMessage, 'role' | 'parts' | 'versions'> {
  return {
    role: overrides.role ?? 'user',
    parts: overrides.parts ?? [],
    versions: [
      {
        id: versionId,
        number: 1n,
        origin: 'typed',
        status: 'complete',
        text: overrides.text ?? '',
        basedOn: null,
        instruction: null,
        createdAt: 0n
      }
    ]
  };
}

const pdf = (sourceId: SourceId | null) => ({
  id: 1n as PartId,
  sourceId,
  sourceName: 'slides.pdf',
  sourceKind: 'pdf' as const
});

describe('canConvertMessage', () => {
  it('accepts user text when text input is supported', () => {
    expect(canConvertMessage(message({ text: 'Notes' }), versionId, ['text'])).toBe(true);
  });

  it('rejects blank text and unsupported text input', () => {
    expect(canConvertMessage(message({ text: '  \n' }), versionId, ['text'])).toBe(false);
    expect(canConvertMessage(message({ text: 'Notes' }), versionId, ['pdf'])).toBe(false);
  });

  it('accepts attached PDFs only when PDF input is supported', () => {
    const withPdf = message({ parts: [pdf(2n as SourceId)] });

    expect(canConvertMessage(withPdf, versionId, ['pdf'])).toBe(true);
    expect(canConvertMessage(withPdf, versionId, ['text'])).toBe(false);
    expect(canConvertMessage(message({ parts: [pdf(null)] }), versionId, ['pdf'])).toBe(false);
  });

  it('rejects assistant messages and unknown versions', () => {
    expect(
      canConvertMessage(message({ role: 'assistant', text: 'Reply' }), versionId, ['text'])
    ).toBe(false);
    expect(canConvertMessage(message({ text: 'Notes' }), 9n as VersionId, ['text'])).toBe(false);
  });
});
