import { themeFailureSchema } from '@study/server/api';
import { parseTheme, serializeTheme } from '@study/theme';
import type { ThemeFile } from '@study/theme';
import { DangerDialog, ErrorState, JsonEditor, toastManager } from '@study/ui';
import { useState } from 'react';

import { toStudyError } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import type { AppearanceModel } from './use-page';

type Editor = { type: 'import' } | { type: 'create' | 'edit'; theme: ThemeFile };

export function ThemeEditor({
  editor,
  model,
  onClose
}: {
  editor: Editor;
  model: AppearanceModel;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [json, setJson] = useState(editor.type === 'import' ? '' : serializeTheme(editor.theme));
  const [error, setError] = useState<'ThemeImportFailed' | 'ThemeIdConflict'>();
  const title = t(
    editor.type === 'import' ? 'AddTheme' : editor.type === 'edit' ? 'EditTheme' : 'CreateTheme'
  );

  async function save() {
    setError(undefined);

    try {
      const parsed = parseTheme(json);
      const contents = serializeTheme(
        editor.type === 'edit' ? { ...parsed, id: editor.theme.id } : parsed
      );

      await (editor.type === 'edit' ? model.saveTheme(contents) : model.importTheme(contents));
      toastManager.add({ title: t('Saved'), type: 'success' });
      onClose();
    } catch (error) {
      const failure = themeFailureSchema.safeParse(toStudyError(error));

      setError(
        failure.success && failure.data.reason === 'themes.write_conflict'
          ? 'ThemeIdConflict'
          : 'ThemeImportFailed'
      );
    }
  }

  async function readFile(file?: File) {
    if (!file) return;

    try {
      if (file.size > 65536) {
        setError('ThemeImportFailed');

        return;
      }

      const contents = await file.text();

      parseTheme(contents);
      setJson(contents);
      setError(undefined);
    } catch {
      setError('ThemeImportFailed');
    }
  }

  return (
    <JsonEditor
      labels={{
        title,
        description: t('ThemeJsonHint'),
        close: t('Close'),
        cancel: t('Cancel'),
        confirm: t(model.pending ? 'Saving' : 'Save'),
        file: t('ChooseThemeFile'),
        field: t('ThemeJson')
      }}
      value={json}
      error={error ? t(error) : undefined}
      pending={model.pending}
      onChange={(value) => {
        setJson(value);
        setError(undefined);
      }}
      onFile={(file) => {
        void readFile(file);
      }}
      onSave={() => {
        void save();
      }}
      onClose={onClose}
    />
  );
}

/** Confirms removal of the selected custom theme and exposes mutation failures. */
function DeleteTheme({
  theme,
  model,
  onClose
}: {
  theme: ThemeFile;
  model: AppearanceModel;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);

  return (
    <DangerDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('DeleteTheme')}
      confirmation={{
        value: t('DeleteConfirmationWord'),
        label: t('DeleteConfirmationInstruction', { word: t('DeleteConfirmationWord') }),
        identity: theme.id
      }}
      description={`${theme.name} — ${t('DeleteThemeHint')}`}
      confirmLabel={t('DeleteTheme')}
      cancelLabel={t('Cancel')}
      pending={model.pending}
      onConfirm={async () => {
        setFailed(false);

        try {
          await model.deleteTheme(theme.id);
          toastManager.add({ title: t('ThemeDeleted'), type: 'success' });
          onClose();
        } catch {
          setFailed(true);
        }
      }}
    >
      {failed && <ErrorState layout="inline" title={t('AppearanceFailed')} />}
    </DangerDialog>
  );
}

ThemeEditor.Delete = DeleteTheme;
