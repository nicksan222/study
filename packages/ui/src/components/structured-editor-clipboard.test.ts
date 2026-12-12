import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { test, vi, expect, afterEach } from 'vite-plus/test';

import { copyEditorSelection, cutEditorSelection } from './structured-editor-clipboard';

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

afterEach(() => {
  vi.unstubAllGlobals();

  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
  else Reflect.deleteProperty(navigator, 'clipboard');
});

function clipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  vi.stubGlobal('ClipboardItem', undefined);
}

test('copies selected text without tracking editor transactions', async () => {
  const editor = new Editor({ extensions: [StarterKit], content: '<p>Selected neighbor</p>' });
  const writeText = vi.fn(async () => undefined);
  const on = vi.spyOn(editor, 'on');

  clipboard(writeText);

  try {
    editor.commands.setTextSelection({ from: 1, to: 9 });
    await copyEditorSelection(editor);
    expect(writeText).toHaveBeenCalledWith('Selected');
    expect(on).not.toHaveBeenCalledWith('transaction', expect.any(Function));
    expect(editor.getText()).toBe('Selected neighbor');
  } finally {
    on.mockRestore();
    editor.destroy();
  }
});

test('cuts only after the clipboard accepts the selected content and keeps native undo', async () => {
  const editor = new Editor({ extensions: [StarterKit], content: '<p>Selected neighbor</p>' });

  clipboard(async () => undefined);

  try {
    editor.commands.setTextSelection({ from: 1, to: 9 });
    await cutEditorSelection(editor);
    expect(editor.getText()).toBe(' neighbor');
    editor.commands.undo();
    expect(editor.getText()).toBe('Selected neighbor');
  } finally {
    editor.destroy();
  }
});

test('retains selected content when clipboard permission is denied', async () => {
  const editor = new Editor({ extensions: [StarterKit], content: '<p>Keep this text</p>' });

  clipboard(async () => {
    throw new Error('Permission denied');
  });

  try {
    editor.commands.selectAll();
    await expect(cutEditorSelection(editor)).rejects.toThrow();
    expect(editor.getText()).toBe('Keep this text');
  } finally {
    editor.destroy();
  }
});

test('keeps content when editing is disabled while clipboard permission is pending', async () => {
  const editor = new Editor({ extensions: [StarterKit], content: '<p>Keep this text</p>' });
  let accept: () => void = () => undefined;

  clipboard(
    () =>
      new Promise<void>((resolve) => {
        accept = resolve;
      })
  );

  try {
    editor.commands.selectAll();
    const cutting = cutEditorSelection(editor);

    editor.setEditable(false);
    accept();
    await cutting;
    expect(editor.getText()).toBe('Keep this text');
  } finally {
    editor.destroy();
  }
});
