import type { Editor, JSONContent } from '@tiptap/core';

export type RichNoteQuote = { text: string; source: string };

/** Adds a passage and where it came from after the current block, ready to continue writing. */
export function insertNoteQuote(editor: Editor, { text, source }: RichNoteQuote) {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  if (!paragraphs.length) return;

  const { $from, $to } = editor.state.selection;
  const empty = $from.depth === 1 && $from.parent.isTextblock && $from.parent.content.size === 0;
  const after = $to.depth === 0 ? $to.pos : $to.after(1);
  const content: JSONContent[] = [
    {
      type: 'blockquote',
      content: [
        ...paragraphs.map((paragraph) => ({
          type: 'paragraph',
          content: [{ type: 'text', text: paragraph }]
        })),
        {
          type: 'paragraph',
          content: [{ type: 'text', text: `— ${source}`, marks: [{ type: 'italic' }] }]
        }
      ]
    },
    { type: 'paragraph' }
  ];

  editor
    .chain()
    .focus()
    .insertContentAt(empty ? { from: $from.before(1), to: $from.after(1) } : after, content)
    .scrollIntoView()
    .run();
}
