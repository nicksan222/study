import { expect, test } from 'vite-plus/test';

import { escapeMarkdown } from './markdown.shared.ts';

test('plain text keeps its punctuation literal', () => {
  expect(
    escapeMarkdown('# not a heading\n1. not a list\n- not a bullet\n*not emphasis* $5\n---')
  ).toBe('\\# not a heading\n1\\. not a list\n\\- not a bullet\n\\*not emphasis\\* \\$5\n\\---');
  expect(escapeMarkdown('Section 2.1 costs 3-4 hours')).toBe('Section 2.1 costs 3-4 hours');
});
