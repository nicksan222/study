import { Node } from '@tiptap/core';
import type { Attributes } from '@tiptap/core';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { Plugin } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';

// Markdown has no merged cells, so a pasted one becomes a single cell.
const unmerged = (attributes: Attributes = {}): Attributes => ({
  ...attributes,
  colspan: { ...attributes.colspan, parseHTML: () => 1 },
  rowspan: { ...attributes.rowspan, parseHTML: () => 1 }
});

/** Markdown keeps a cell on one line, which leaves no room for lists, headings or other blocks. */
const noteCells = [TableCell, TableHeader].map((cell) =>
  cell.extend({
    content: 'paragraph+',
    addAttributes() {
      return unmerged(this.parent?.());
    }
  })
);

/** A Markdown table has one header row, its first; anything else changes when it is reopened. */
function singleHeaderRow({ doc, schema, tr }: EditorState) {
  const { tableCell, tableHeader } = schema.nodes;

  doc.descendants((node, position, parent, index) => {
    if (node.type.name !== 'tableRow') return !node.isTextblock;

    const type = index === 0 && parent?.type.name === 'table' ? tableHeader : tableCell;

    node.forEach((cell, offset) => {
      if (cell.type !== type) tr.setNodeMarkup(position + 1 + offset, type, cell.attrs);
    });

    return false;
  });

  return tr.docChanged ? tr : null;
}

const noteRow = TableRow.extend({
  addProseMirrorPlugins: () => [
    new Plugin({
      appendTransaction: (transactions, _, state) =>
        transactions.some(({ docChanged }) => docChanged) ? singleHeaderRow(state) : null
    })
  ]
});

const noteTable = Node.create({
  ...Table.config,
  // The default lexer already emits GFM tables. Keep the extension's optional
  // tokenizer from registering on the shared MarkdownManager lexer.
  markdownTokenizer: undefined
}).configure({ renderWrapper: true });

/** Tables limited to what a note's Markdown can store. */
export const noteTables = [noteRow, ...noteCells, noteTable];
