import { Appearance } from '@study/server/api';
import type { Appearance as AppearanceMode } from '@study/theme';

const modes = {
  [Appearance.LIGHT]: 'light',
  [Appearance.DARK]: 'dark',
  [Appearance.SYSTEM]: 'system'
} satisfies Record<Appearance, AppearanceMode>;

const codes = Object.values(Appearance);

export function toAppearanceMode(appearance: Appearance): AppearanceMode {
  return modes[appearance];
}

export function toAppearanceCode(mode: AppearanceMode): Appearance {
  return codes.find((code) => modes[code] === mode) ?? Appearance.DARK;
}
