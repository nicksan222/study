import type { IconComponent } from '@study/icons';

import type { StructuredEditorLabels } from './structured-editor-types';

export type WritingEditorLabels = StructuredEditorLabels &
  Record<
    | 'checklist'
    | 'checklistItem'
    | 'moreTools'
    | 'insertMenu'
    | 'insertText'
    | 'insertContent'
    | 'formula'
    | 'formulaLatex'
    | 'formulaPreview'
    | 'formulaInvalid'
    | 'insertFormula'
    | 'saveFormula',
    string
  >;

/** Something the application can add to a note, offered after the editor's own insertions. */
export type WritingInsertAction = {
  id: string;
  label: string;
  Icon: IconComponent;
  run: () => void;
};
