import type { Detected } from './sniff.ts';

export function isDelimitedSource({ kind, mime }: Detected) {
  return kind === 'spreadsheet' && (mime === 'text/csv' || mime === 'text/tab-separated-values');
}
