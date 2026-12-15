import { describe, expect, test } from 'vite-plus/test';

import { StudyError } from '../../api/errors.ts';
import { document, orStudyError, SourceRead } from './common.decoder.ts';

describe('source decoder primitives', () => {
  test('accepts the exact byte limit and rejects an invalid or exceeded limit', () => {
    const bytes = Uint8Array.of(1, 2);

    expect(() => new SourceRead().accept(bytes, 2)).not.toThrow();

    for (const limit of [0, 1, 2.5, Infinity])
      expect(() => new SourceRead().accept(bytes, limit)).toThrow(
        expect.objectContaining({ kind: 'invalid_input' })
      );
  });

  test('preserves the abort reason before checking size', () => {
    const cause = new Error('test cancellation');

    expect(() => new SourceRead(AbortSignal.abort(cause)).accept(Uint8Array.of(1), 0)).toThrow(
      expect.objectContaining({ kind: 'cancelled', cause })
    );
  });

  test('retains existing domain classifications and wraps unknown failures with their cause', () => {
    const classify = orStudyError('internal', 'Failed to read source');
    const invalid = new StudyError('invalid_input', 'Corrupt record');
    const cause = new Error('reader fault');

    expect(classify(invalid)).toBe(invalid);
    expect(classify(cause)).toMatchObject({
      kind: 'internal',
      message: 'Failed to read source',
      cause
    });
  });

  test('builds a document with caller-supplied pages and omission metadata', () => {
    expect(document([], 'fixture', { pageCount: 2, omissions: ['formatting'] })).toStrictEqual({
      blocks: [],
      meta: {
        extractor: 'fixture',
        extractorVersion: 1,
        pageCount: 2,
        provider: null,
        omissions: ['formatting'],
        durationMs: null,
        refiners: [],
        waitingFor: [],
        corrected: false
      }
    });
  });
});
