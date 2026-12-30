import type { SpokenLanguage } from '#core/speech';

type Words = Readonly<Record<SpokenLanguage, string>>;

/** What a reader says for a symbol the voice does not know, or knows only as a noise. */
const symbols: Readonly<Record<string, Words>> = {
  '→': { en: 'to', it: 'a' },
  '⇒': { en: 'so', it: 'quindi' },
  '=': { en: 'equals', it: 'uguale a' },
  '≠': { en: 'is not equal to', it: 'diverso da' },
  '≈': { en: 'about', it: 'circa' },
  '<': { en: 'less than', it: 'minore di' },
  '>': { en: 'greater than', it: 'maggiore di' },
  '≤': { en: 'less than or equal to', it: 'minore o uguale a' },
  '≥': { en: 'greater than or equal to', it: 'maggiore o uguale a' },
  '+': { en: 'plus', it: 'più' },
  '−': { en: 'minus', it: 'meno' },
  '±': { en: 'plus or minus', it: 'più o meno' },
  '×': { en: 'times', it: 'per' },
  '÷': { en: 'divided by', it: 'diviso' },
  '√': { en: 'square root of', it: 'radice quadrata di' },
  '∑': { en: 'sum of', it: 'somma di' },
  '∫': { en: 'integral of', it: 'integrale di' },
  '∞': { en: 'infinity', it: 'infinito' }
};

const powers: Readonly<Record<string, Words>> = {
  '²': { en: 'squared', it: 'al quadrato' },
  '³': { en: 'cubed', it: 'al cubo' }
};

const toThePower: Words = { en: 'to the power of', it: 'alla' };

/** A raised number after what it raises. Before a letter it is an isotope, before a sign a charge. */
const power = /(?<=[\p{L}\p{Nd})])⁻?[⁰¹²³⁴-⁹ⁿ]+(?![⁰¹²³⁴-⁹⁺⁻])/gu;

/** Fractions in one character, which would run into a whole number written before them. */
const fraction = /[¼-¾⅐-⅞]/g;

const greekLetters = 'αβγδεζηθικλμνξοπρσςτυφχψω';

const greekNames: Readonly<Record<SpokenLanguage, readonly string[]>> = {
  en: 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma sigma tau upsilon phi chi psi omega'.split(
    ' '
  ),
  it: 'alfa beta gamma delta epsilon zeta eta teta iota cappa lambda mi ni csi omicron pi ro sigma sigma tau ipsilon fi chi psi omega'.split(
    ' '
  )
};

const symbol = new RegExp(`[${Object.keys(symbols).join('')}]`, 'gu');

/** One Greek letter on its own, as formulas use it. Greek words are another language. */
const greekLetter = /(?<!\p{Script=Greek})\p{Script=Greek}(?!\p{Script=Greek})/gu;

/** Everything but Latin letters with their accents, digits and ordinary punctuation. */
const unreadable = /[^\p{Script=Latin}\u0300-\u036f\x20-\x7e’‘“”«»–—…°€£]+/gu;

/**
 * `text` as the voice can read it, or nothing when it holds no word or number for it. The voice
 * was trained on Latin script: it reads any other character as an invented sound, not a silence.
 */
export function speakable(text: string, language: SpokenLanguage): string {
  const readable = text
    .replace(
      power,
      (raised) => ` ${powers[raised]?.[language] ?? `${toThePower[language]} ${raised}`} `
    )
    .replace(fraction, ' $&')
    .normalize('NFKC')
    .replaceAll('⁄', '/')
    .replace(symbol, (found) => ` ${symbols[found]![language]} `)
    .replace(/\p{Cf}/gu, '')
    .replace(greekLetter, (letter) => ` ${greekName(letter, language)} `)
    .replace(unreadable, ' ');

  return /[\p{Script=Latin}\d]/u.test(readable) ? tidy(readable) : '';
}

const greekName = (letter: string, language: SpokenLanguage) =>
  greekNames[language][greekLetters.indexOf(letter.toLowerCase())] ?? '';

/** Closes the gaps that removed words leave behind, with the punctuation that went with them. */
const tidy = (text: string) =>
  text
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[.,;:!?)])/g, '')
    .replace(/^[\s.,;:!?)]+/, '')
    .trim();
