import type { createLocalization, StaticMessageKey } from '@study/localization';

type Localization = ReturnType<typeof createLocalization>;

/** The value a setting still holds after a change to it failed to save. */
export type SavedSettingValue =
  | { readonly kind: 'count'; readonly unit: 'second' | 'pixel'; readonly value: number }
  | { readonly kind: 'switch'; readonly value: boolean }
  | { readonly kind: 'choice'; readonly label: StaticMessageKey }
  | { readonly kind: 'unknown' };

function savedValueText({ t, count }: Pick<Localization, 't' | 'count'>, saved: SavedSettingValue) {
  switch (saved.kind) {
    case 'count':
      return count(saved.unit, saved.value);
    case 'switch':
      return t(saved.value ? 'SettingSwitchOn' : 'SettingSwitchOff');
    case 'choice':
      return t(saved.label);
    case 'unknown':
      return undefined;
  }
}

/** Explains that a change was not saved, naming the setting and the value it still holds. */
export function unsavedSettingDetail(
  localization: Pick<Localization, 't' | 'count'>,
  setting: string,
  saved: SavedSettingValue
): string {
  const value = savedValueText(localization, saved);

  return value === undefined
    ? localization.t('SettingUnsavedKeptDetail', { setting })
    : localization.t('SettingUnsavedDetail', { setting, value });
}
