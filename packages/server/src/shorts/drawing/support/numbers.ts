import type { ShortLanguage } from '../../entities/short.entity.ts';

const locales: Record<ShortLanguage, string> = { english: 'en', italian: 'it' };

/**
 * A number as short as a label needs it, such as 1.2M, or 1,2 Mln in Italian. Small numbers keep
 * more decimals, or 0.25 and 0.3 would read the same.
 */
export const compact = (value: number, language: ShortLanguage) =>
  Intl.NumberFormat(locales[language], {
    notation: 'compact',
    ...(value < 10 ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: 1 })
  }).format(value);

/** A share of 100 with the decimals it was given, such as 12.5%. */
export const percentage = (share: number, language: ShortLanguage) =>
  `${Intl.NumberFormat(locales[language], { maximumFractionDigits: 2 }).format(share)}%`;

/**
 * Counts up to the number inside a text such as "8.2 billion" or "1 in 5". The number keeps its
 * own separators on the way, so it reads the same in every language and does not jump at the end.
 */
export const counted = (text: string, progress: number): string =>
  progress >= 1
    ? text
    : text.replace(/\d(?:[\d.,]*\d)?/, (number) => runningNumber(number, progress));

function runningNumber(number: string, progress: number): string {
  const digits = number.replaceAll(/\D/g, '');
  const now = String(Math.floor(Number(digits) * progress)).padStart(digits.length, '0');
  let place = 0;
  const running = number.replaceAll(/\d/g, () => now[place++]!);
  const whole = running.length - decimalsOf(number);

  return running.slice(0, whole).replace(/^[0.,]+(?=\d)/, '') + running.slice(whole);
}

/** How many characters the decimals of a number take, with their mark. */
function decimalsOf(number: string): number {
  const last = /[.,](\d+)$/.exec(number);

  if (!last) return 0;

  const [tail, digits] = last;
  const before = number.slice(0, -tail!.length);
  const thousands = digits!.length === 3 && !/^0|[.,]/.test(before.replaceAll(tail![0]!, ''));

  return thousands ? 0 : tail!.length;
}
