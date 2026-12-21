import {
  AppearanceIcon,
  BackIcon,
  DarkThemeIcon,
  DesktopIcon,
  LanguagesIcon,
  LightThemeIcon,
  LinkIcon,
  NextIcon,
  RefreshIcon,
  SidebarSettingsIcon,
  ZoomInIcon,
  ZoomOutIcon
} from '@study/icons';
import { Appearance, Language } from '@study/server/api';
import type { AppSettings } from '@study/server/api';
import {
  ContextMenuCheckboxItem,
  ContextMenuGroup,
  ContextMenuGroupLabel,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSubmenu,
  ContextMenuSubmenuPopup,
  ContextMenuSubmenuTrigger
} from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useRouter } from '@tanstack/react-router';

import { appSettingsQueryOptions } from '#client/lib/app-settings.queries.ts';
import { applyAppearance, loadAppearance } from '#client/lib/appearance.ts';
import { appUrl, copyText } from '#client/lib/context-menu.ts';
import { useI18n, useLanguage } from '#client/lib/i18n.tsx';
import {
  useWorkspacePreferenceControls,
  useWorkspacePreferences
} from '#client/lib/workspace-preferences.queries.ts';
import { useAppSettingsPatch } from '#client/pages/settings/general/app-settings.ts';

const zoomStep = 10;

const zoomMin = 50;

const zoomMax = 200;

const zoomDefault = 100;

/** The next zoom level one step from `current`, kept within the range settings accept. */
function stepZoom(current: number, direction: -1 | 1): number {
  return Math.min(zoomMax, Math.max(zoomMin, current + direction * zoomStep));
}

/** Back, forward and copying the open page, as a browser's page menu offers them. */
export function HistoryMenuItems() {
  const { t } = useI18n();
  const router = useRouter();
  const href = useLocation({ select: (location) => location.href });

  return (
    <>
      <ContextMenuItem disabled={!router.history.canGoBack()} onClick={() => router.history.back()}>
        <BackIcon aria-hidden="true" />
        {t('ContextMenuBack')}
      </ContextMenuItem>
      <ContextMenuItem onClick={() => router.history.forward()}>
        <NextIcon aria-hidden="true" />
        {t('ContextMenuForward')}
      </ContextMenuItem>
      <ContextMenuItem onClick={() => void router.invalidate()}>
        <RefreshIcon aria-hidden="true" />
        {t('ContextMenuRefresh')}
      </ContextMenuItem>
      <ContextMenuItem onClick={() => void copyText(appUrl(href))}>
        <LinkIcon aria-hidden="true" />
        {t('ContextMenuCopyPageLink')}
      </ContextMenuItem>
    </>
  );
}

/** Sidebar layout preferences, saved as the workspace settings page saves them. */
export function ViewSubmenu() {
  const { t } = useI18n();
  const preferences = useWorkspacePreferences();
  const { mutation } = useWorkspacePreferenceControls();

  return (
    <ContextMenuSubmenu>
      <ContextMenuSubmenuTrigger>
        <SidebarSettingsIcon aria-hidden="true" />
        {t('ContextMenuView')}
      </ContextMenuSubmenuTrigger>
      <ContextMenuSubmenuPopup aria-label={t('ContextMenuView')}>
        <ContextMenuGroup>
          <ContextMenuGroupLabel>{t('WorkspaceDensity')}</ContextMenuGroupLabel>
          <ContextMenuRadioGroup
            value={preferences.sidebarDensity}
            onValueChange={(value: typeof preferences.sidebarDensity) =>
              mutation.mutate({ sidebarDensity: value })
            }
          >
            <ContextMenuRadioItem value="comfortable">
              {t('WorkspaceComfortable')}
            </ContextMenuRadioItem>
            <ContextMenuRadioItem value="compact">{t('WorkspaceCompact')}</ContextMenuRadioItem>
          </ContextMenuRadioGroup>
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuGroup>
          <ContextMenuGroupLabel>{t('WorkspaceTimeFormat')}</ContextMenuGroupLabel>
          <ContextMenuRadioGroup
            value={preferences.sidebarTimeFormat}
            onValueChange={(value: typeof preferences.sidebarTimeFormat) =>
              mutation.mutate({ sidebarTimeFormat: value })
            }
          >
            <ContextMenuRadioItem value="relative">
              {t('WorkspaceRelativeTime')}
            </ContextMenuRadioItem>
            <ContextMenuRadioItem value="absolute">
              {t('WorkspaceAbsoluteTime')}
            </ContextMenuRadioItem>
          </ContextMenuRadioGroup>
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuCheckboxItem
          checked={preferences.sidebarCompactNavigation}
          onCheckedChange={(checked) => mutation.mutate({ sidebarCompactNavigation: checked })}
        >
          {t('SidebarCompactNavigation')}
        </ContextMenuCheckboxItem>
        <ContextMenuCheckboxItem
          checked={preferences.expandPages}
          onCheckedChange={(checked) => mutation.mutate({ expandPages: checked })}
        >
          {t('WorkspaceExpandPages')}
        </ContextMenuCheckboxItem>
      </ContextMenuSubmenuPopup>
    </ContextMenuSubmenu>
  );
}

/** Light or dark appearance and the interface zoom, saved as the settings page saves them. */
export function AppearanceSubmenu() {
  const { t } = useI18n();
  const settings = useQuery(appSettingsQueryOptions()).data;
  const patch = useAppSettingsPatch();
  const zoom = settings?.zoomPercent ?? zoomDefault;
  // The menu unmounts once an item is chosen, so the saved change is applied here rather than
  // waiting for a mounted settings effect to reconcile it.
  const apply = (change: Partial<Pick<AppSettings, 'appearance' | 'zoomPercent'>>) =>
    void patch
      .mutateAsync(change)
      .then(() => loadAppearance())
      .then(applyAppearance)
      .catch(() => {});

  return (
    <ContextMenuSubmenu>
      <ContextMenuSubmenuTrigger>
        <AppearanceIcon aria-hidden="true" />
        {t('Appearance')}
      </ContextMenuSubmenuTrigger>
      <ContextMenuSubmenuPopup aria-label={t('Appearance')}>
        <ContextMenuRadioGroup
          value={settings?.appearance}
          onValueChange={(appearance: Appearance) => apply({ appearance })}
        >
          <ContextMenuRadioItem disabled={!settings} value={Appearance.SYSTEM}>
            <DesktopIcon aria-hidden="true" />
            {t('SystemAppearance')}
          </ContextMenuRadioItem>
          <ContextMenuRadioItem disabled={!settings} value={Appearance.LIGHT}>
            <LightThemeIcon aria-hidden="true" />
            {t('Light')}
          </ContextMenuRadioItem>
          <ContextMenuRadioItem disabled={!settings} value={Appearance.DARK}>
            <DarkThemeIcon aria-hidden="true" />
            {t('Dark')}
          </ContextMenuRadioItem>
        </ContextMenuRadioGroup>
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={!settings || zoom >= zoomMax}
          onClick={() => apply({ zoomPercent: stepZoom(zoom, 1) })}
        >
          <ZoomInIcon aria-hidden="true" />
          {t('ContextMenuZoomIn')}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!settings || zoom <= zoomMin}
          onClick={() => apply({ zoomPercent: stepZoom(zoom, -1) })}
        >
          <ZoomOutIcon aria-hidden="true" />
          {t('ContextMenuZoomOut')}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!settings || zoom === zoomDefault}
          onClick={() => apply({ zoomPercent: zoomDefault })}
        >
          {t('ContextMenuZoomReset', { zoom })}
        </ContextMenuItem>
      </ContextMenuSubmenuPopup>
    </ContextMenuSubmenu>
  );
}

/** Switches the interface language, saved as the general settings page saves it. */
export function LanguageSubmenu() {
  const { t } = useI18n();
  const { setLocale } = useLanguage();
  const settings = useQuery(appSettingsQueryOptions()).data;
  const patch = useAppSettingsPatch();

  return (
    <ContextMenuSubmenu>
      <ContextMenuSubmenuTrigger>
        <LanguagesIcon aria-hidden="true" />
        {t('GeneralSettingsLanguage')}
      </ContextMenuSubmenuTrigger>
      <ContextMenuSubmenuPopup aria-label={t('GeneralSettingsLanguage')}>
        <ContextMenuRadioGroup
          value={settings?.language}
          onValueChange={(language: Language) =>
            void patch
              .mutateAsync({ language })
              .then(() => setLocale(language === Language.ITALIAN ? 'italian' : 'english'))
              .catch(() => {})
          }
        >
          <ContextMenuRadioItem disabled={!settings} value={Language.ENGLISH}>
            {t('EnglishOwnName')}
          </ContextMenuRadioItem>
          <ContextMenuRadioItem disabled={!settings} value={Language.ITALIAN}>
            {t('ItalianOwnName')}
          </ContextMenuRadioItem>
        </ContextMenuRadioGroup>
      </ContextMenuSubmenuPopup>
    </ContextMenuSubmenu>
  );
}
