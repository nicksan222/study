/** @file Tests the plain-text chat list presentation of Assistant replies and default titles. */

import { test } from '@study/testing';

import { assistantChatTitle, isNewChatTitle, plainPreview } from './assistant-text.ts';

test.unit.stable('chat previews show the visible text of a Markdown reply', ({ expect }) => {
  const cases: [markdown: string, preview: string][] = [
    ['Plain sentence.', 'Plain sentence.'],
    [
      'Done. New cards per day is now **20**, read back and verified.\n\n**24** flashcards are due.',
      'Done. New cards per day is now 20, read back and verified. 24 flashcards are due.'
    ],
    [
      '## Glycolysis\n\n- Splits *glucose*\n- Makes `2 ATP`',
      'Glycolysis Splits glucose Makes 2 ATP'
    ],
    ['See [Lecture 7](https://example.com/7) and ![chart](a.png).', 'See Lecture 7 and chart.'],
    ['> Quoted ~~old~~ text[^1]', 'Quoted old text'],
    ['```ts\nconst atp = 32;\n```', 'const atp = 32;'],
    ['| Stage | ATP |\n| --- | --- |\n| Glycolysis | 2 |', 'Stage ATP Glycolysis 2'],
    [
      'Index array[0], snake_case_name and 2 * 3 * 4 stay.',
      'Index array[0], snake_case_name and 2 * 3 * 4 stay.'
    ]
  ];

  for (const [markdown, preview] of cases) expect(plainPreview(markdown)).toBe(preview);
});

test.unit.stable('chat previews end on a whole word within the list measure', ({ expect }) => {
  const preview = plainPreview(`**${'Mitocondrio '.repeat(30).trim()}**`);

  expect([...preview].length).toBeLessThanOrEqual(160);
  expect(preview).toMatch(/Mitocondrio…$/);
});

test.unit.stable('new chats carry the default title of the app language', ({ expect }) => {
  expect(assistantChatTitle('english')).toBe('New chat');
  expect(assistantChatTitle('italian')).toBe('Nuova chat');
  expect(isNewChatTitle('Nuova chat')).toBe(true);
  expect(isNewChatTitle('Compare mitosis and meiosis')).toBe(false);
});
