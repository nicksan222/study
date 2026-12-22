import { SourcesIcon } from '@study/icons';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import { createRef } from 'react';
import { expect, test, vi } from 'vite-plus/test';

import { RichNoteContent, RichNoteEditor, RichNoteSummary } from './rich-note';
import type { RichNoteEditorHandle } from './rich-note';
import type { WritingEditorLabels, WritingInsertAction } from './writing-editor-types';
import { WritingSurface } from './writing-surface';

const labels = new Proxy({} as WritingEditorLabels, { get: (_, key) => String(key) });

function mount(value: string, insertActions?: WritingInsertAction[]) {
  const ref = createRef<RichNoteEditorHandle>();
  const saved = { value };
  const view = render(
    <WritingSurface heading="Title">
      <RichNoteEditor
        ref={ref}
        variant="writing"
        value={value}
        onChange={(next) => {
          saved.value = next;
        }}
        label="Note"
        placeholder=""
        labels={labels}
        insertActions={insertActions}
      />
    </WritingSurface>
  );
  const input = screen.getByRole('textbox', { name: 'Note' });
  const { editor } = input as HTMLElement & { editor: Editor };

  act(() => void editor.commands.setTextSelection(editor.state.doc.content.size - 1));

  return {
    ref,
    saved,
    view,
    input,
    editor,
    type(text: string) {
      for (const character of text)
        act(() => {
          const { view, state } = editor;
          const { from, to } = state.selection;
          const insert = () => state.tr.insertText(character);

          if (!view.someProp('handleTextInput', (run) => run(view, from, to, character, insert)))
            view.dispatch(insert());
        });
    },
    press: (key: string) => fireEvent.keyDown(input, { key })
  };
}

const options = () => screen.queryAllByRole('option').map((option) => option.id.split('-').at(-1));

test('keeps every kind of list item when a checklist is edited and reopened', () => {
  const { view, saved, type } = mount(
    '- [ ] Read\n- [x] Revise **twice**\n  - [ ] Nested\n- [ ] \n- Plain\n\n1. First\n\nEnd'
  );

  type('ing');
  view.unmount();
  mount(saved.value);

  const boxes = screen.getAllByRole('checkbox');

  expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([
    false,
    true,
    false,
    false
  ]);
  expect(screen.getByText('twice').tagName).toBe('STRONG');
  expect(screen.getByText('Plain').closest('ul')).not.toHaveAttribute('data-type', 'taskList');
  expect(screen.getByText('First').closest('ol')).not.toBeNull();
  expect(screen.getByText('Ending')).toBeVisible();
});

test('summarizes a note that begins with a checklist by its first task', () => {
  const view = render(<RichNoteSummary value={'- [ ] Read'} />);

  expect(view.container).toHaveTextContent(/^Read$/);
});

test('shows checklists in read-only notes', () => {
  const view = render(<RichNoteContent value={'- [x] Read'} />);

  expect(view.container).toHaveTextContent('Read');
  expect(view.container).not.toHaveTextContent('[x]');
});

test('filters the slash menu and replaces the slash with the chosen block', async () => {
  const { type, press, saved, input } = mount('');

  type('/');
  expect(await screen.findByRole('listbox', { name: 'insertMenu' })).toBeVisible();
  type('check');
  expect(options()).toEqual(['checklist']);
  expect(input).toHaveAttribute('aria-activedescendant', screen.getByRole('option').id);
  press('Enter');
  expect(screen.queryByRole('listbox')).toBeNull();
  type('Read');
  expect(saved.value.trim()).toBe('- [ ] Read');
});

test.each([
  ['an open task', '- [ ] ', '- [ ] Read'],
  ['a finished task', '- [x] ', '- [x] Read'],
  ['a task below a plain item', '- Plan\n[ ] ', '- Plan\n\n- [ ] Read']
])('turns a typed list marker and box into %s', (_, typed, markdown) => {
  const { type, press, saved } = mount('');

  typed.split('\n').forEach((line, index) => {
    if (index > 0) press('Enter');

    type(line);
  });
  type('Read');
  expect(saved.value.trim()).toBe(markdown);
});

test('leaves the text alone when the slash menu is dismissed', async () => {
  const { type, press, saved } = mount('');

  type('/');
  await screen.findByRole('listbox');
  press('Escape');
  expect(screen.queryByRole('listbox')).toBeNull();
  type('home');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(saved.value.trim()).toBe('/home');
});

test.each([
  ['inside a word', 'and', undefined],
  ['pasted', '', 'paste']
])('does not open the slash menu for a slash %s', (_, before, uiEvent) => {
  const { editor } = mount(before);

  act(() => {
    const transaction = editor.state.tr.insertText('/');

    editor.view.dispatch(uiEvent ? transaction.setMeta('uiEvent', uiEvent) : transaction);
  });
  expect(screen.queryByRole('listbox')).toBeNull();
});

test('runs the insertions the application adds to the slash menu', async () => {
  const run = vi.fn();
  const { type, press, saved } = mount('', [
    { id: 'source', label: 'From materials', Icon: SourcesIcon, run }
  ]);

  type('/');
  await screen.findByRole('listbox');
  type('mat');
  expect(options()).toEqual(['source']);
  press('Tab');
  expect(run).toHaveBeenCalledOnce();
  expect(saved.value.trim()).toBe('');
});

test('inserts a formula from the slash menu and edits it where it stands', async () => {
  const { type, press, saved, editor } = mount('');

  type('/');
  await screen.findByRole('listbox');
  type('formula');
  press('Enter');

  const source = await screen.findByRole('textbox', { name: 'formulaLatex' });

  fireEvent.change(source, { target: { value: '\\frac{a' } });
  expect(screen.getByRole('button', { name: 'insertFormula' })).toBeDisabled();
  expect(screen.getByText('formulaInvalid')).toBeVisible();
  fireEvent.change(source, { target: { value: '\\frac{a}{b}' } });
  fireEvent.click(screen.getByRole('button', { name: 'insertFormula' }));
  await waitFor(() => expect(saved.value).toContain('\\frac{a}{b}'));

  act(() => void editor.commands.setNodeSelection(0));
  press('Enter');
  fireEvent.change(await screen.findByRole('textbox', { name: 'formulaLatex' }), {
    target: { value: 'x^2' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'saveFormula' }));
  await waitFor(() => expect(saved.value).toContain('x^2'));
  expect(saved.value).not.toContain('frac');
});

test('quotes a source after the current paragraph and continues below it', () => {
  const { ref, saved, type } = mount('Before');

  act(() => ref.current!.insertQuote!({ text: 'One\nline\n\nTwo', source: 'Slides.pdf' }));
  type('After');
  expect(saved.value.trim()).toBe('Before\n\n> One line\n>\n> Two\n>\n> *— Slides.pdf*\n\nAfter');
});

test('keeps typing in the note while a format is pressed', () => {
  mount('Text');

  // The browser moves focus on mousedown unless it is cancelled.
  expect(fireEvent.mouseDown(screen.getByRole('button', { name: 'bold' }))).toBe(false);
});

test('places the editor tools above the title', () => {
  mount('');

  const toolbar = screen.getByRole('group', { name: 'formatting' });

  expect(toolbar.compareDocumentPosition(screen.getByText('Title'))).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING
  );
});
