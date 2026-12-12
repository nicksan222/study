import type { ProjectId, AppearancePreferencesPatch, StudyClient } from '@study/server/api';
import type { Appearance as AppearanceMode } from '@study/theme';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { appSettingsQueryOptions } from '#client/lib/app-settings.queries.ts';
import { toAppearanceCode } from '#client/lib/appearance-mode.ts';
import { applyAppearance } from '#client/lib/appearance.ts';
import type { loadAppearance } from '#client/lib/appearance.ts';

import { useAppSettingsPatch } from './general/app-settings';
import type { SettingsSectionId } from './page.view';

type ThemeProcedures = StudyClient['themes'];

interface AppearanceModelBase {
  loading: boolean;
  error: boolean;
  pending: boolean;
  retry: () => void;
  setPreferences: (patch: AppearancePreferencesPatch) => void;
  setZoom: (percent: number) => void;
  setAppearance: (mode: AppearanceMode) => void;
  selectTheme: (id: string) => void;
  importTheme: (json: string) => ReturnType<ThemeProcedures['importTheme']>;
  saveTheme: (json: string) => ReturnType<ThemeProcedures['save']>;
  deleteTheme: (id: string) => ReturnType<ThemeProcedures['delete']>;
}

export type LoadedAppearanceModel = AppearanceModelBase & {
  data: Awaited<ReturnType<typeof loadAppearance>>;
};

export type AppearanceModel = LoadedAppearanceModel | (AppearanceModelBase & { data?: undefined });

/** Loads persisted appearance data and refreshes it after preference or theme mutations. */
export function useAppearance(): AppearanceModel {
  const settings = useQuery(appSettingsQueryOptions());
  const selected = useQuery(orpc.themes.selectedTheme.queryOptions({ input: {} }));
  const themes = useQuery(orpc.themes.list.queryOptions({ input: { limit: 100 } }));
  const preferences = useQuery(orpc.settings.appearancePreferences.queryOptions({ input: {} }));
  const data = useMemo(
    () =>
      settings.data && selected.isSuccess && themes.data && preferences.data
        ? {
            settings: settings.data,
            selected: selected.data,
            themes: themes.data.items,
            preferences: preferences.data
          }
        : undefined,
    [settings.data, selected.isSuccess, selected.data, themes.data, preferences.data]
  );
  const saveSettings = useAppSettingsPatch();
  const savePreferences = useMutation(orpc.settings.saveAppearancePreferences.mutationOptions());
  const select = useMutation(orpc.themes.select.mutationOptions());
  const importTheme = useMutation(orpc.themes.importTheme.mutationOptions());
  const saveTheme = useMutation(orpc.themes.save.mutationOptions());
  const deleteTheme = useMutation(orpc.themes.delete.mutationOptions());
  const queries = [settings, selected, themes, preferences];
  const mutations = [saveSettings, savePreferences, select, importTheme, saveTheme, deleteTheme];

  useEffect(() => {
    if (data) applyAppearance(data);
  }, [data]);

  return {
    data,
    loading: queries.some((query) => query.isPending),
    error: queries.some((query) => query.isError) || mutations.some((mutation) => mutation.isError),
    pending: mutations.some((mutation) => mutation.isPending),
    retry: () => {
      queries.forEach((query) => query.refetch());
      mutations.forEach((mutation) => mutation.reset());
    },
    setPreferences: (value) => {
      savePreferences.mutate(value);
    },
    setZoom: (zoomPercent) => {
      if (settings.data) void saveSettings.mutateAsync({ zoomPercent }).catch(() => {});
    },
    setAppearance: (mode) => {
      if (settings.data)
        void saveSettings.mutateAsync({ appearance: toAppearanceCode(mode) }).catch(() => {});
    },
    selectTheme: (id) => {
      select.mutate({ id });
    },
    importTheme: (json) => importTheme.mutateAsync({ json }),
    saveTheme: (json) => saveTheme.mutateAsync({ json }),
    deleteTheme: (id) => deleteTheme.mutateAsync({ id })
  };
}

/** Keeps section navigation local and clears search when opening a different settings section. */
export function usePage(
  onClose?: () => void,
  initialSection: SettingsSectionId = 'appearance',
  workspaceProject?: ProjectId
) {
  const navigate = useNavigate();
  const scope = useSearch({ from: '__root__' });
  const model = useAppearance();
  const [search, onSearch] = useState('');
  const [section, setSection] = useState<SettingsSectionId>(initialSection);

  return {
    onProjectDeleted: (id: ProjectId) => {
      const activeProject =
        workspaceProject === undefined ? scope.project : String(workspaceProject);

      if (activeProject === String(id)) {
        void navigate({ to: '/notes', search: {}, replace: true });
      } else if (scope.project === String(id)) {
        void navigate({
          to: '.',
          search: (previous) => ({ ...previous, project: undefined }),
          replace: true
        });
      }
    },
    search,
    onSearch,
    section,
    onSectionChange: (next: SettingsSectionId) => {
      onSearch('');
      setSection(next);
    },
    model,
    onClose:
      onClose ??
      (() => {
        void navigate({ to: '/notes' });
      })
  };
}
