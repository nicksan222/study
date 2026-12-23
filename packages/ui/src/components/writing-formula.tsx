import type { Editor } from '@tiptap/core';
import { NodeSelection, Plugin, PluginKey, Selection } from '@tiptap/pm/state';
import katex from 'katex';
import { useEffect, useEffectEvent, useId, useState } from 'react';

import { Button } from './button';
import { Dialog, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from './dialog';
import { NoteMath } from './note-math';
import { Textarea } from './textarea';
import type { WritingEditorLabels } from './writing-editor-types';

/** A formula being written: a new one, or the one at a document position. */
export type FormulaTarget = { latex: string; display: boolean; position?: number };

const formulaKey = new PluginKey('writing-formula');

export function newFormula(editor: Editor): FormulaTarget {
  const { $from, empty } = editor.state.selection;

  // An empty line of its own takes a displayed formula; anywhere else it joins the text.
  return {
    latex: '',
    display: empty && $from.depth === 1 && $from.parent.content.size === 0
  };
}

/** Opens a formula for editing when it is clicked, or selected and confirmed with Enter. */
export function useFormulaEditing(editor: Editor, onEdit: (target: FormulaTarget) => void) {
  const edit = useEffectEvent(onEdit);

  useEffect(() => {
    const open = (
      node: { type: { name: string }; attrs: { latex?: string } },
      position: number
    ) => {
      if (!editor.isEditable || !/^(?:inline|block)NoteMath$/.test(node.type.name)) return false;

      edit({
        latex: node.attrs.latex ?? '',
        display: node.type.name === 'blockNoteMath',
        position
      });

      return true;
    };

    editor.registerPlugin(
      new Plugin({
        key: formulaKey,
        props: {
          handleClickOn: (_view, _position, node, nodePosition, _event, direct) =>
            direct && open(node, nodePosition),
          handleKeyDown: (view, event) => {
            const { selection } = view.state;

            return (
              event.key === 'Enter' &&
              !event.isComposing &&
              selection instanceof NodeSelection &&
              open(selection.node, selection.from)
            );
          }
        }
      }),
      (plugin, plugins) => [plugin, ...plugins]
    );

    return () => {
      if (!editor.isDestroyed) editor.unregisterPlugin(formulaKey);
    };
  }, [editor]);
}

function validFormula(latex: string) {
  try {
    katex.renderToString(latex, { throwOnError: true, strict: 'ignore', maxExpand: 200 });

    return true;
  } catch {
    return false;
  }
}

function saveFormula(editor: Editor, { display, position }: FormulaTarget, latex: string) {
  const chain = editor.chain().focus();

  if (position !== undefined)
    return chain
      .command(({ tr }) => {
        tr.setNodeAttribute(position, 'latex', latex);

        return true;
      })
      .run();

  if (display)
    return chain
      .insertContent([{ type: 'blockNoteMath', attrs: { latex } }, { type: 'paragraph' }])
      .run();

  return chain.insertContent({ type: 'inlineNoteMath', attrs: { latex } }).run();
}

export function FormulaDialog({
  editor,
  labels,
  target,
  onClose
}: {
  editor: Editor;
  labels: WritingEditorLabels;
  target: FormulaTarget | null;
  onClose: () => void;
}) {
  const close = () => {
    const position = target?.position;

    // An edited formula is still selected, so the next key typed would replace it.
    if (position !== undefined)
      editor.commands.command(({ tr }) => {
        tr.setSelection(Selection.near(tr.doc.resolve(position + 1)));

        return true;
      });

    onClose();
  };

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && close()}>
      <DialogPopup closeLabel={labels.cancel} className="structured-editor-insert-dialog">
        {target && <FormulaForm editor={editor} labels={labels} target={target} onClose={close} />}
      </DialogPopup>
    </Dialog>
  );
}

function FormulaForm({
  editor,
  labels,
  target,
  onClose
}: {
  editor: Editor;
  labels: WritingEditorLabels;
  target: FormulaTarget;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(target.latex);
  const invalidId = useId();
  // A formula inside a sentence is stored on that sentence's line.
  const latex = target.display ? draft.trim() : draft.trim().replace(/\s*\n\s*/g, ' ');
  const valid = latex.length > 0 && validFormula(latex);
  const invalid = latex.length > 0 && !valid;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{labels.formula}</DialogTitle>
      </DialogHeader>
      <form
        onSubmit={(event) => {
          event.preventDefault();

          if (!valid) return;

          saveFormula(editor, target, latex);
          onClose();
        }}
      >
        <div className="structured-editor-insert-fields">
          <label>
            {labels.formulaLatex}
            <Textarea
              value={draft}
              rows={3}
              size="compact"
              spellCheck={false}
              autoCapitalize="off"
              placeholder="\frac{a}{b}"
              className="writing-formula-source"
              aria-invalid={invalid}
              aria-describedby={invalid ? invalidId : undefined}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing)
                  return;

                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }}
            />
          </label>
          <div className="writing-formula-preview" role="group" aria-label={labels.formulaPreview}>
            {valid && <NoteMath latex={latex} display={target.display} />}
          </div>
          <p id={invalidId} role="status">
            {invalid && labels.formulaInvalid}
          </p>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            {labels.cancel}
          </Button>
          <Button type="submit" disabled={!valid}>
            {target.position === undefined ? labels.insertFormula : labels.saveFormula}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
