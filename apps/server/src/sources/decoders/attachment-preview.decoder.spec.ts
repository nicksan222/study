import { describe, expect, test } from 'vite-plus/test';

import { delimitedPreview } from './attachment-preview.decoder.ts';

const bytes = (value: string) => new TextEncoder().encode(value);

describe('delimitedPreview', () => {
  test('preserves quoted delimiters and ragged rows in a BOM-prefixed attachment', () => {
    expect(delimitedPreview(bytes('\uFEFFname,count\n"a,b",1\n"c"'), 'text/csv')).toStrictEqual({
      kind: 'table',
      columns: 2,
      rows: [['name', 'count'], ['a,b', '1'], ['c']],
      limited: false
    });
  });

  test('limits preview rows and columns while reporting truncation', () => {
    const row = Array.from({ length: 25 }, (_, index) => String(index));
    const input = Array.from({ length: 61 }, () => row.join('\t')).join('\n');

    expect(delimitedPreview(bytes(input), 'text/tab-separated-values')).toStrictEqual({
      kind: 'table',
      columns: 24,
      rows: Array.from({ length: 60 }, () => row.slice(0, 24)),
      limited: true
    });
  });

  test('reports invalid UTF-8 and unclosed fields as unavailable', () => {
    const invalid = { kind: 'unavailable', reason: 'invalid' };

    expect(delimitedPreview(Uint8Array.of(0xff), 'text/csv')).toStrictEqual(invalid);
    expect(delimitedPreview(bytes('a,"unclosed'), 'text/csv')).toStrictEqual(invalid);
  });
});
