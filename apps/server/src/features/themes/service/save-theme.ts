/** @file Updates a theme definition in the catalog. */

import { writeTheme } from './write-theme.ts';

export function saveTheme({ json }: { json: string }) {
  return writeTheme(json, true);
}
