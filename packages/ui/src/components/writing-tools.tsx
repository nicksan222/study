import { InsertTableIcon, LinkIcon, MoreToolsIcon, SigmaIcon } from '@study/icons';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { createContext, use, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { Button } from './button';
import { Menu, MenuItem, MenuPopup, MenuTrigger } from './menu';
import { richNoteCommands, runRichNoteCommand } from './rich-note-commands';
import type { RichNoteCommandId } from './rich-note-commands';
import {
  FormatButton,
  FormatButtons,
  HistoryButtons,
  TextStyleMenu,
  ToolbarDivider
} from './rich-note-formatting';
import { StructuredLinkDialog } from './structured-editor-link';
import { StructuredTableControls, StructuredTableDialog } from './structured-editor-table';
import type { WritingEditorLabels, WritingInsertAction } from './writing-editor-types';
import { FormulaDialog, newFormula, useFormulaEditing } from './writing-formula';
import type { FormulaTarget } from './writing-formula';
import { WritingSlashMenu } from './writing-slash-menu';

/** Where a writing page shows its editor's tools; undefined outside one, null until it mounts. */
export const WritingToolsHost = createContext<HTMLElement | null | undefined>(undefined);

const secondaryInline = ['underline', 'strike'] as const;

const secondaryBlocks = ['numbered', 'quote', 'code'] as const;

const slashText = [
  ['heading', '#'],
  ['subheading', '##'],
  ['bullets', '-'],
  ['numbered', '1.'],
  ['checklist', '[ ]'],
  ['quote', '>'],
  ['code', '```']
] as const satisfies readonly (readonly [RichNoteCommandId, string])[];

/** A writing page's toolbar, slash menu and the dialogs both of them open. */
export function WritingTools({
  editor,
  labels,
  disabled,
  insertActions = [],
  end
}: {
  editor: Editor;
  labels: WritingEditorLabels;
  disabled: boolean;
  insertActions?: WritingInsertAction[];
  end?: ReactNode;
}) {
  const host = use(WritingToolsHost);
  const [dialog, setDialog] = useState<'table' | 'link' | null>(null);
  const [formula, setFormula] = useState<FormulaTarget | null>(null);
  const cell = useEditorState({
    editor,
    selector: ({ editor: current }) => current.isActive('table')
  });
  const addFormula = () => setFormula(newFormula(editor));
  const ribbon = (
    <WritingToolbar
      editor={editor}
      labels={labels}
      disabled={disabled}
      end={end}
      onFormula={addFormula}
      onLink={() => setDialog('link')}
      onTable={() => setDialog('table')}
    />
  );

  useFormulaEditing(editor, setFormula);

  return (
    <>
      {host === undefined ? ribbon : host && createPortal(ribbon, host)}
      <WritingSlashMenu
        editor={editor}
        label={labels.insertMenu}
        sections={[
          {
            label: labels.insertText,
            items: cell
              ? []
              : slashText.map(([id, hint]) => ({
                  id,
                  hint,
                  label: labels[id],
                  Icon: richNoteCommands[id].Icon,
                  run: () => runRichNoteCommand(editor, id)
                }))
          },
          {
            label: labels.insertContent,
            items: [
              { id: 'formula', label: labels.formula, Icon: SigmaIcon, run: addFormula },
              ...(cell
                ? []
                : [
                    {
                      id: 'table',
                      label: labels.insertTable,
                      Icon: InsertTableIcon,
                      run: () =>
                        void editor
                          .chain()
                          .focus()
                          .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                          .run()
                    }
                  ]),
              ...insertActions
            ]
          }
        ]}
      />
      <StructuredTableDialog
        editor={editor}
        labels={labels}
        markdown
        open={dialog === 'table'}
        onOpenChange={(open) => setDialog(open ? 'table' : null)}
      />
      <StructuredLinkDialog
        editor={editor}
        labels={labels}
        open={dialog === 'link'}
        onOpenChange={(open) => setDialog(open ? 'link' : null)}
      />
      <FormulaDialog
        editor={editor}
        labels={labels}
        target={formula}
        onClose={() => setFormula(null)}
      />
    </>
  );
}

function WritingToolbar({
  editor,
  labels,
  disabled,
  end,
  onFormula,
  onLink,
  onTable
}: {
  editor: Editor;
  labels: WritingEditorLabels;
  disabled: boolean;
  end?: ReactNode;
  onFormula: () => void;
  onLink: () => void;
  onTable: () => void;
}) {
  const { code, cell } = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      code: current.isActive('codeBlock'),
      cell: current.isActive('table')
    })
  });
  const formats = { editor, labels, disabled };
  const blocks = { ...formats, disabled: disabled || cell };
  const insertions = [
    { id: 'formula', Icon: SigmaIcon, run: onFormula },
    { id: 'link', Icon: LinkIcon, run: onLink }
  ] as const;

  return (
    <div className="rich-note-ribbon writing-toolbar">
      <div className="rich-note-toolbar" role="group" aria-label={labels.formatting}>
        <HistoryButtons {...formats} />
        <ToolbarDivider />
        <TextStyleMenu {...blocks} clearable />
        <ToolbarDivider />
        <FormatButtons ids={['bold', 'italic']} {...formats} />
        <span className="writing-toolbar-secondary">
          <FormatButtons ids={secondaryInline} {...formats} />
        </span>
        <ToolbarDivider />
        <FormatButtons ids={['bullets', 'checklist']} {...blocks} />
        <span className="writing-toolbar-secondary">
          <FormatButtons ids={secondaryBlocks} {...blocks} />
          <ToolbarDivider />
          {insertions.map(({ id, Icon, run }) => (
            <FormatButton
              key={id}
              label={labels[id]}
              Icon={Icon}
              disabled={disabled || code}
              onClick={run}
            />
          ))}
        </span>
        <StructuredTableControls
          editor={editor}
          labels={labels}
          disabled={disabled || code}
          markdown
          onInsert={onTable}
        />
      </div>
      <Menu>
        <MenuTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost-muted"
              className="writing-toolbar-more"
              disabled={disabled}
              aria-label={labels.moreTools}
              title={labels.moreTools}
            />
          }
        >
          <MoreToolsIcon size={16} aria-hidden="true" />
        </MenuTrigger>
        <MenuPopup align="end">
          {[...secondaryInline, ...secondaryBlocks].map((id) => {
            const { Icon } = richNoteCommands[id];
            const block = secondaryBlocks.some((candidate) => candidate === id);

            return (
              <MenuItem
                key={id}
                disabled={cell && block}
                onClick={() => runRichNoteCommand(editor, id)}
              >
                <Icon aria-hidden="true" />
                {labels[id]}
              </MenuItem>
            );
          })}
          {insertions.map(({ id, Icon, run }) => (
            <MenuItem key={id} disabled={code} onClick={run}>
              <Icon aria-hidden="true" />
              {labels[id]}
            </MenuItem>
          ))}
        </MenuPopup>
      </Menu>
      {end && <div className="rich-note-toolbar-end">{end}</div>}
    </div>
  );
}
