import { ClearFormattingIcon, ExpandIcon, RedoIcon, UndoIcon } from '@study/icons';
import type { IconComponent } from '@study/icons';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import type { ReactNode } from 'react';

import { Button } from './button';
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from './menu';
import { richNoteCommands, runRichNoteCommand } from './rich-note-commands';
import type { RichNoteCommandId } from './rich-note-commands';
import type { RichNoteLabels } from './rich-note-labels';

export function FormatButton({
  label,
  Icon,
  pressed,
  disabled,
  onClick
}: {
  label: string;
  Icon: IconComponent;
  pressed?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      size="icon-sm"
      variant="ghost-muted"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      // Taking focus would swallow whatever is typed before the editor gets it back.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      <Icon size={16} aria-hidden="true" />
    </Button>
  );
}

export function TextStyleMenu({
  editor,
  labels,
  disabled,
  clearable = false
}: {
  editor: Editor;
  labels: RichNoteLabels;
  disabled: boolean;
  clearable?: boolean;
}) {
  const style = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      if (current.isActive('heading', { level: 1 })) return 'heading';

      return current.isActive('heading', { level: 2 }) ? 'subheading' : 'paragraph';
    }
  });

  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant="ghost-muted"
            size="sm"
            className="rich-note-text-style"
            disabled={disabled}
            aria-label={`${labels.textStyle}: ${labels[style]}`}
          />
        }
      >
        {labels[style]}
        <ExpandIcon size={14} aria-hidden="true" />
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuItem onClick={() => editor.chain().focus().setParagraph().run()}>
          {labels.paragraph}
        </MenuItem>
        <MenuItem onClick={() => editor.chain().focus().setHeading({ level: 1 }).run()}>
          {labels.heading}
        </MenuItem>
        <MenuItem onClick={() => editor.chain().focus().setHeading({ level: 2 }).run()}>
          {labels.subheading}
        </MenuItem>
        {clearable && (
          <>
            <MenuSeparator />
            <MenuItem onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}>
              {labels.clear}
            </MenuItem>
          </>
        )}
      </MenuPopup>
    </Menu>
  );
}

/** Toggles for the named formats, pressed while the selection has them. */
export function FormatButtons<Id extends RichNoteCommandId>({
  ids,
  editor,
  labels,
  disabled
}: {
  ids: readonly Id[];
  editor: Editor;
  labels: Record<Id, string>;
  disabled: boolean;
}) {
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => ids.filter((id) => richNoteCommands[id].active(current))
  });

  return ids.map((id) => (
    <FormatButton
      key={id}
      label={labels[id]}
      Icon={richNoteCommands[id].Icon}
      pressed={active.includes(id)}
      disabled={disabled}
      onClick={() => runRichNoteCommand(editor, id)}
    />
  ));
}

export function HistoryButtons({
  editor,
  labels,
  disabled
}: {
  editor: Editor;
  labels: RichNoteLabels;
  disabled: boolean;
}) {
  const available = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      undo: current.can().undo(),
      redo: current.can().redo()
    })
  });

  return (
    <>
      <FormatButton
        label={labels.undo}
        Icon={UndoIcon}
        disabled={disabled || !available.undo}
        onClick={() => editor.chain().focus().undo().run()}
      />
      <FormatButton
        label={labels.redo}
        Icon={RedoIcon}
        disabled={disabled || !available.redo}
        onClick={() => editor.chain().focus().redo().run()}
      />
    </>
  );
}

export function ToolbarDivider() {
  return <span className="rich-note-toolbar-divider" aria-hidden="true" />;
}

const inlineFormats = ['bold', 'italic', 'underline', 'strike'] as const;

const blockFormats = ['bullets', 'numbered', 'quote', 'code'] as const;

/** Formatting controls for the editors that keep their toolbar beside the content. */
export function RichNoteFormatting({
  editor,
  labels,
  disabled,
  structured = false,
  controls
}: {
  editor: Editor;
  labels: RichNoteLabels;
  disabled: boolean;
  structured?: boolean;
  controls?: ReactNode;
}) {
  // Structured pages have no underline or quote block to store.
  const stored = (id: RichNoteCommandId) => !structured || (id !== 'underline' && id !== 'quote');
  const formats = { editor, labels, disabled };

  return (
    <div className="rich-note-toolbar" role="group" aria-label={labels.formatting}>
      <TextStyleMenu {...formats} />
      <ToolbarDivider />
      <FormatButtons ids={inlineFormats.filter(stored)} {...formats} />
      <ToolbarDivider />
      <FormatButtons ids={blockFormats.filter(stored)} {...formats} />
      <FormatButton
        label={labels.clear}
        Icon={ClearFormattingIcon}
        disabled={disabled}
        onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
      />
      {controls}
      <ToolbarDivider />
      <HistoryButtons {...formats} />
    </div>
  );
}
