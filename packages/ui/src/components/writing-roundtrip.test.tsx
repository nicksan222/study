import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Editor, JSONContent } from '@tiptap/core';
import { expect, test } from 'vite-plus/test';

import { RichNoteEditor } from './rich-note';
import type { WritingEditorLabels } from './writing-editor-types';

const labels = new Proxy({} as WritingEditorLabels, { get: (_, key) => String(key) });

function mount(value = '') {
  const saved = { value };
  const view = render(
    <RichNoteEditor
      variant="writing"
      value={value}
      onChange={(next) => {
        saved.value = next;
      }}
      label="Note"
      placeholder=""
      labels={labels}
    />
  );
  const { editor } = screen.getByRole('textbox', { name: 'Note' }) as HTMLElement & {
    editor: Editor;
  };

  return { editor, saved, view };
}

/** What a document becomes after it is saved and opened again. */
function reopen(content: JSONContent[]) {
  const { editor, saved, view } = mount();

  act(() => void editor.commands.setContent({ type: 'doc', content }, { emitUpdate: true }));

  const before = editor.getJSON();

  view.unmount();

  return { before, after: mount(saved.value).editor.getJSON(), markdown: saved.value };
}

const text = (value: string, ...marks: string[]): JSONContent => ({
  type: 'text',
  text: value,
  ...(marks.length > 0 && { marks: marks.map((type) => ({ type })) })
});

const line: JSONContent = { type: 'hardBreak' };

const paragraph = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });

const list = (type: string, item: string, ...items: string[]): JSONContent => ({
  type,
  content: items.map((value) => ({ type: item, content: [paragraph(text(value))] }))
});

/** The visible text with the marks on each run, ignoring attributes the editor fills in. */
const runs = (document: JSONContent) =>
  document.content?.[0]?.content?.map((node) => [
    node.text ?? node.type,
    (node.marks ?? []).map((mark) => mark.type).sort()
  ]);

const shape = (document: JSONContent) =>
  document.content?.map((node) => [node.type, node.content?.length]);

test.each([
  ['bold ending in punctuation before a letter', [text('(ATP)', 'bold'), text('ase')]],
  ['italic ending in punctuation before a letter', [text('(ATP)', 'italic'), text('ase')]],
  ['strike ending in punctuation before a letter', [text('(ATP)', 'strike'), text('ase')]],
  ['bold starting with punctuation after a letter', [text('pre'), text('(ATP)', 'bold')]],
  ['struck underline against a letter', [text('old', 'strike', 'underline'), text('er')]],
  ['bold code before a letter', [text('ATP', 'bold', 'code'), text('s')]],
  ['bold punctuation inside a heading word', [text('(ATP)', 'bold'), text('ase')], 'heading'],
  ['a price between dollar signs', [text('$5$ or $6$')]],
  ['formatted text between dollar signs', [text('$'), text('5', 'bold'), text('$')]],
  ['a line break', [text('a'), line, text('b')]],
  ['consecutive line breaks', [text('a'), line, line, text('b')]],
  ['a leading line break', [line, text('b')]],
  ['a line break in a heading', [text('a'), line, text('b')], 'heading'],
  ['a line break between bold words', [text('a', 'bold'), line, text('b', 'bold')], 'heading'],
  ['ordinary bold inside a word', [text('un'), text('bold', 'bold'), text('ed')]]
] as [string, JSONContent[], string?][])('keeps %s', (_, content, type = 'paragraph') => {
  const { before, after, markdown } = reopen([{ type, content }]);

  expect(shape(after), markdown).toEqual(shape(before));

  expect(runs(after), markdown).toEqual(runs(before));
});

test.each([
  ['bulletList', 'listItem'],
  ['orderedList', 'listItem'],
  ['taskList', 'taskItem']
])('keeps two adjacent lists apart: %s', (type, item) => {
  const { before, after, markdown } = reopen([
    list(type, item, 'One', 'Two'),
    paragraph(),
    list(type, item, 'Three')
  ]);

  expect(
    shape(after)?.filter(([name]) => name === type),
    markdown
  ).toEqual(shape(before)?.filter(([name]) => name === type));
});

test('keeps a line break inside a list item', () => {
  const { before, after, markdown } = reopen([
    {
      type: 'bulletList',
      content: [{ type: 'listItem', content: [paragraph(text('a'), line, text('b'))] }]
    }
  ]);

  expect(after, markdown).toEqual(before);
});

test('keeps an empty table', () => {
  const { editor, saved, view } = mount();

  act(() => void editor.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: true }));
  view.unmount();
  mount(saved.value);
  expect(screen.getByRole('table')).toBeVisible();
});

test.each(['saveFormula', 'cancel'])('continues after a formula: %s', async (button) => {
  const { editor } = mount('$x$ end');

  act(() => void editor.commands.setNodeSelection(1));
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Note' }), { key: 'Enter' });
  await screen.findByRole('dialog');
  // The dialog's close button is also labelled "cancel".
  fireEvent.click(screen.getAllByRole('button', { name: button })[0]);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  act(() => editor.view.dispatch(editor.state.tr.insertText('!')));
  expect(editor.getJSON().content?.[0]?.content?.[0]?.type).toBe('inlineNoteMath');
});

test('continues after a link without extending it', async () => {
  const { editor } = mount();

  fireEvent.click(screen.getByRole('button', { name: 'link' }));
  fireEvent.change(await screen.findByRole('textbox', { name: 'linkUrl' }), {
    target: { value: 'https://example.com/' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'saveLink' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  act(() => editor.view.dispatch(editor.state.tr.insertText('!')));
  expect(editor.getJSON().content?.[0]?.content?.at(-1)).toEqual({ type: 'text', text: '!' });
});

const cells = (document: JSONContent) =>
  document.content?.[0]?.content?.map((row) => row.content?.map(({ type }) => type));

const table = '| A | B |\n| --- | --- |\n| 1 | 2 |';

test.each([
  ['a row above the header', (editor: Editor) => editor.commands.addRowBefore()],
  ['the header row removed', (editor: Editor) => editor.commands.deleteRow()],
  ['a column before the first', (editor: Editor) => editor.commands.addColumnBefore()],
  ['two paragraphs in a cell', (editor: Editor) => editor.commands.splitBlock()],
  [
    'a pasted table without a header and with merged cells',
    (editor: Editor) =>
      editor.commands.setContent(
        '<table><tr><td colspan="2">A</td></tr><tr><td>1</td><td>2</td></tr></table>',
        { contentType: 'html', emitUpdate: true }
      )
  ],
  [
    'a formula with a bar in a cell',
    (editor: Editor) =>
      editor.commands.insertContent({ type: 'inlineNoteMath', attrs: { latex: '|x|' } })
  ]
])('keeps a table with %s', (_, change) => {
  const { editor, saved, view } = mount(table);

  act(() => void editor.commands.setTextSelection(3));
  act(() => void change(editor));

  const before = editor.getJSON();

  view.unmount();

  const after = mount(saved.value).editor.getJSON();

  expect(cells(after), saved.value).toEqual(cells(before));
  expect(cells(before)?.[0]?.every((type) => type === 'tableHeader')).toBe(true);
  expect(JSON.stringify(after).includes('|x|'), saved.value).toBe(
    JSON.stringify(before).includes('|x|')
  );
});

test('offers only what fits inside a table cell', () => {
  const { editor } = mount(table);

  act(() => void editor.commands.setTextSelection(3));

  for (const name of ['bullets', 'checklist', 'quote', 'code', 'insertTable'])
    expect(screen.getByRole('button', { name }), name).toBeDisabled();

  for (const name of ['bold', 'formula', 'link', 'table'])
    expect(screen.getByRole('button', { name }), name).toBeEnabled();

  act(() => void editor.commands.toggleBulletList());
  expect(cells(editor.getJSON())).toEqual([
    ['tableHeader', 'tableHeader'],
    ['tableCell', 'tableCell']
  ]);
  expect(screen.queryByRole('list')).toBeNull();
});
