import {
  BlockquoteIcon,
  BoldIcon,
  BulletListIcon,
  ChecklistIcon,
  CodeBlockIcon,
  HeadingIcon,
  ItalicIcon,
  NumberedListIcon,
  StrikethroughIcon,
  SubheadingIcon,
  UnderlineIcon
} from '@study/icons';
import type { IconComponent } from '@study/icons';
import type { ChainedCommands, Editor } from '@tiptap/core';

type RichNoteCommand = {
  Icon: IconComponent;
  active: (editor: Editor) => boolean;
  apply: (chain: ChainedCommands) => ChainedCommands;
};

/** One definition per format, so toolbars, menus and the slash menu always do the same thing. */
export const richNoteCommands = {
  heading: {
    Icon: HeadingIcon,
    active: (editor) => editor.isActive('heading', { level: 1 }),
    apply: (chain) => chain.setHeading({ level: 1 })
  },
  subheading: {
    Icon: SubheadingIcon,
    active: (editor) => editor.isActive('heading', { level: 2 }),
    apply: (chain) => chain.setHeading({ level: 2 })
  },
  bold: {
    Icon: BoldIcon,
    active: (editor) => editor.isActive('bold'),
    apply: (chain) => chain.toggleBold()
  },
  italic: {
    Icon: ItalicIcon,
    active: (editor) => editor.isActive('italic'),
    apply: (chain) => chain.toggleItalic()
  },
  underline: {
    Icon: UnderlineIcon,
    active: (editor) => editor.isActive('underline'),
    apply: (chain) => chain.toggleUnderline()
  },
  strike: {
    Icon: StrikethroughIcon,
    active: (editor) => editor.isActive('strike'),
    apply: (chain) => chain.toggleStrike()
  },
  bullets: {
    Icon: BulletListIcon,
    active: (editor) => editor.isActive('bulletList'),
    apply: (chain) => chain.toggleBulletList()
  },
  numbered: {
    Icon: NumberedListIcon,
    active: (editor) => editor.isActive('orderedList'),
    apply: (chain) => chain.toggleOrderedList()
  },
  checklist: {
    Icon: ChecklistIcon,
    active: (editor) => editor.isActive('taskList'),
    apply: (chain) => chain.toggleTaskList()
  },
  quote: {
    Icon: BlockquoteIcon,
    active: (editor) => editor.isActive('blockquote'),
    apply: (chain) => chain.toggleBlockquote()
  },
  code: {
    Icon: CodeBlockIcon,
    active: (editor) => editor.isActive('codeBlock'),
    apply: (chain) => chain.toggleCodeBlock()
  }
} as const satisfies Record<string, RichNoteCommand>;

export type RichNoteCommandId = keyof typeof richNoteCommands;

export function runRichNoteCommand(editor: Editor, id: RichNoteCommandId) {
  richNoteCommands[id].apply(editor.chain().focus()).run();
}
