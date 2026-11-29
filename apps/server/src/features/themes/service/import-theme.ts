/** @file Imports a theme definition in the catalog. */

import { writeTheme } from './write-theme.ts';

export function importTheme({ json }: { json: string }) {
  return writeTheme(json, false);
}
