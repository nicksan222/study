import type { Locale } from './catalog.ts';

export function joined(parts: readonly string[]): string {
  return parts.filter((part) => part.trim()).join(' · ');
}

function decimal(locale: Locale, value: number, places: number): string {
  const result = value.toFixed(places);

  return locale === 'italian' ? result.replace('.', ',') : result;
}

export function mediaSize(locale: Locale, bytes: number): string {
  bytes = Math.max(0, bytes);

  if (bytes < 1024) return `${bytes} B`;

  let power = 1;
  const rounded = (p: number) => Math.round((bytes / 1024 ** p) * 10) / 10;

  while (power < 3 && rounded(power) >= 1024) power++;

  return `${decimal(locale, rounded(power), 1)} ${['KiB', 'MiB', 'GiB'][power - 1]}`;
}

export function secondsTaken(locale: Locale, seconds: number): string {
  return `${decimal(locale, seconds, 1)} s`;
}
