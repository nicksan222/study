import {
  CopyIcon,
  DownloadIcon,
  CustomizeThemeIcon,
  EditIcon,
  AddIcon,
  DeleteIcon
} from '@study/icons';
import { defaultThemeId, serializeTheme } from '@study/theme';
import type { ThemeFile } from '@study/theme';
import {
  ColorSchemeControls,
  Button,
  downloadFile,
  IconButton,
  Settings,
  ThemeSwatches
} from '@study/ui';
import { useState } from 'react';

import { toAppearanceMode } from '#client/lib/appearance-mode.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { ThemeEditor } from './theme-editor';
import type { LoadedAppearanceModel } from './use-page';

/** Switches between system, light and dark appearance preferences. */
export function ColorScheme({
  model,
  showHeading = true
}: {
  model: LoadedAppearanceModel;
  showHeading?: boolean;
}) {
  const { t } = useI18n();
  const data = model.data;
  const mode = toAppearanceMode(data.settings.appearance);
  const theme = data.themes.find((item) => item.id === (data.selected ?? defaultThemeId)) ?? {};

  return (
    <ColorSchemeControls
      title={showHeading ? t('ColorScheme') : undefined}
      label={t('ColorScheme')}
      theme={theme}
      disabled={model.pending}
      choices={(['system', 'light', 'dark'] as const).map((value) => ({
        value,
        label: t(value === 'system' ? 'SystemAppearance' : value === 'light' ? 'Light' : 'Dark'),
        selected: mode === value
      }))}
      onSelect={model.setAppearance}
    />
  );
}

type Editor = { type: 'import' } | { type: 'create' | 'edit'; theme: ThemeFile };

function downloadTheme(theme: ThemeFile) {
  downloadFile(`${theme.id}.json`, new Blob([serializeTheme(theme)], { type: 'application/json' }));
}

const themeOrder = new Map([
  ['tokyo-night', 0],
  ['catppuccin', 1],
  ['rose-pine', 2],
  ['nord', 3],
  ['t3-code', 4],
  ['grove', 5],
  ['ocean', 6],
  ['ember', 7],
  ['iris', 8]
]);

/** Lists built-in and custom themes with selection, import and editing actions. */
export function ThemeLibrary({
  model,
  search = ''
}: {
  model: LoadedAppearanceModel;
  search?: string;
}) {
  const { t } = useI18n();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [removing, setRemoving] = useState<ThemeFile | null>(null);
  const fresh = (theme?: ThemeFile): ThemeFile => ({
    ...theme,
    version: 1,
    id: crypto.randomUUID(),
    name: theme ? `${theme.name} (${t('ThemeCopy')})` : t('UntitledTheme')
  });
  const action = (label: string, icon: React.ReactNode, onClick: () => void) => (
    <IconButton label={label} size="icon-sm" disabled={model.pending} onClick={onClick}>
      {icon}
    </IconButton>
  );

  const data = model.data;
  const selectedId = data.selected ?? defaultThemeId;
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const themes = data.themes
    .filter((theme) => theme.name.toLocaleLowerCase().includes(normalizedSearch))
    .toSorted(
      (a, b) =>
        (themeOrder.get(a.id) ?? themeOrder.size) - (themeOrder.get(b.id) ?? themeOrder.size)
    );

  return (
    <Settings.Section
      variant="theme-library"
      title={t('Themes')}
      actions={
        <>
          <Button
            variant="outline"
            disabled={model.pending}
            onClick={() => setEditor({ type: 'create', theme: fresh() })}
          >
            <CustomizeThemeIcon aria-hidden="true" />
            {t('CreateTheme')}
          </Button>
          <Button
            variant="outline"
            disabled={model.pending}
            onClick={() => setEditor({ type: 'import' })}
          >
            <AddIcon aria-hidden="true" />
            {t('AddTheme')}
          </Button>
        </>
      }
    >
      {themes.length === 0 && <Settings.Empty>{t('SearchNoResults')}</Settings.Empty>}
      <Settings.Grid>
        {themes.map((theme) => {
          const selected = selectedId === theme.id;

          return (
            <Settings.ThemeCard
              key={theme.id}
              name={theme.name}
              selected={selected}
              disabled={model.pending}
              onSelect={() => model.selectTheme(theme.id)}
              preview={<ThemeSwatches theme={theme} selected={selected} />}
              actions={
                <>
                  {action(
                    `${t('DuplicateTheme')}: ${theme.name}`,
                    <CopyIcon aria-hidden="true" />,
                    () => setEditor({ type: 'create', theme: fresh(theme) })
                  )}
                  {!theme.builtin && (
                    <>
                      {action(
                        `${t('EditTheme')}: ${theme.name}`,
                        <EditIcon aria-hidden="true" />,
                        () => setEditor({ type: 'edit', theme })
                      )}
                      {action(
                        `${t('ExportTheme')}: ${theme.name}`,
                        <DownloadIcon aria-hidden="true" />,
                        () => downloadTheme(theme)
                      )}
                      {action(
                        `${t('DeleteTheme')}: ${theme.name}`,
                        <DeleteIcon aria-hidden="true" />,
                        () => setRemoving(theme)
                      )}
                    </>
                  )}
                </>
              }
            />
          );
        })}
      </Settings.Grid>
      {editor && (
        <ThemeEditor
          key={editor.type === 'import' ? 'import' : editor.theme.id}
          editor={editor}
          model={model}
          onClose={() => setEditor(null)}
        />
      )}
      {removing && (
        <ThemeEditor.Delete theme={removing} model={model} onClose={() => setRemoving(null)} />
      )}
    </Settings.Section>
  );
}
