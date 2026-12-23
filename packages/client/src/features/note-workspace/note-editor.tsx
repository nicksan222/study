import { RichNoteEditor } from '@study/ui';
import type { RichNoteEditorHandle, RichNoteSnapshot, WritingInsertAction } from '@study/ui';
import { useLayoutEffect, useRef } from 'react';
import type { Ref, ReactNode } from 'react';

import { DictationButton } from '#client/features/voice/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useWorkspacePreferences } from '#client/lib/workspace-preferences.queries.ts';

import { useNoteLabels, useWritingEditorLabels } from '../document-presentation';
import { useEditorDictation } from './use-editor-dictation';

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === 'function') ref(value);
  else if (ref) ref.current = value;
}

function useVariantProps(variant: 'notebook' | 'writing', insertActions?: WritingInsertAction[]) {
  const { t } = useI18n();
  const labels = useNoteLabels();
  const writingLabels = useWritingEditorLabels();

  return variant === 'writing'
    ? { variant, labels: writingLabels, insertActions, placeholder: t('NoteWritingPlaceholder') }
    : { labels, placeholder: t('NotePagePlaceholder') };
}

/** Adapts the shared text editor to the note's bilingual controls. */
export function NoteEditor({
  ref,
  value,
  onChange,
  disabled,
  label,
  toolbarEnd,
  resume,
  variant = 'notebook',
  insertActions,
  targetKey
}: {
  ref?: Ref<RichNoteEditorHandle>;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  label?: string;
  toolbarEnd?: ReactNode;
  variant?: 'notebook' | 'writing';
  /** What the "/" menu offers besides the editor's own insertions. Writing editors only. */
  insertActions?: WritingInsertAction[];
  /** What writing continues from when this editor replaces the one it began in. */
  resume?: RichNoteSnapshot;
  targetKey: string | number | bigint;
}) {
  const { t } = useI18n();
  const variantProps = useVariantProps(variant, insertActions);
  const preferences = useWorkspacePreferences();

  const editor = useRef<RichNoteEditorHandle>(null);
  const dictation = useEditorDictation(editor, value);

  useLayoutEffect(() => {
    if (resume?.selection)
      editor.current?.restoreSelection(resume.selection, { focus: true, reveal: true });
  }, [resume]);

  return (
    <RichNoteEditor
      ref={(handle) => {
        editor.current = handle;

        assignRef(ref, handle);
      }}
      toolbarEnd={
        <>
          {toolbarEnd}
          <DictationButton targetKey={targetKey} disabled={disabled} {...dictation} />
        </>
      }
      value={value}
      resume={resume}
      onChange={onChange}
      disabled={disabled}
      spellcheck={preferences.spellcheck}
      fontSize={preferences.editorFontSize}
      label={label ?? t('NotePageEditor')}
      {...variantProps}
    />
  );
}
