import type { Editor } from '@tiptap/core';

import { slashKey } from './writing-slash';

/** Whether replacing the editor now would drop something only its own page holds. */
function isMidGesture(editor: Editor) {
  if (editor.isDestroyed) return false;

  return (
    !!slashKey.getState(editor.state) ||
    editor.view.composing ||
    !!editor.view.dom.ownerDocument.activeElement?.closest('[data-study-ui-portal]')
  );
}

/** Resolves once no menu, dialog or composed character is open over the editor, or it is gone. */
export function editorSettled(editor: Editor) {
  if (!isMidGesture(editor)) return Promise.resolve();

  const { dom } = editor.view;
  const page = dom.ownerDocument;

  return new Promise<void>((resolve) => {
    const check = () => {
      if (isMidGesture(editor)) return;

      editor.off('transaction', check);
      editor.off('destroy', check);
      dom.removeEventListener('compositionend', check);
      page.removeEventListener('focusin', check);
      resolve();
    };

    editor.on('transaction', check);
    editor.on('destroy', check);
    dom.addEventListener('compositionend', check);
    page.addEventListener('focusin', check);
  });
}
