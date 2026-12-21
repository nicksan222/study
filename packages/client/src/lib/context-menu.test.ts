import { expect, test } from 'vite-plus/test';

import { markdownLink, markdownQuote } from './context-menu';

test.each([
  ['Cells', 'https://study.app/notes/1', '[Cells](https://study.app/notes/1)'],
  ['[Draft] notes\\', 'https://study.app/a', '[\\[Draft\\] notes\\\\](https://study.app/a)'],
  ['Wiki', 'https://study.app/a?q=(x)', '[Wiki](https://study.app/a?q=%28x%29)']
])('markdownLink(%j) stays a single link', (label, url, expected) => {
  expect(markdownLink(label, url)).toBe(expected);
});

test('markdownQuote quotes every line, blank ones included', () => {
  expect(markdownQuote('First\n\nSecond\n')).toBe('> First\n>\n> Second');
});
