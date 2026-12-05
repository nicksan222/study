import { parseTheme } from '@study/theme';

import { invalidThemeFile } from '../../errors.ts';

export function parseThemeInput(json: string) {
  try {
    return parseTheme(json);
  } catch (cause) {
    throw invalidThemeFile(cause);
  }
}
