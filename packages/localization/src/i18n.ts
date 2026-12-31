import { catalogs } from './catalog.ts';
import type { Locale, MessageKey } from './catalog.ts';
import type { ParameterNames } from './parameters.ts';

/** Values are inserted literally; renderers remain responsible for escaping HTML. */
export type MessageParameters<K extends MessageKey> = {
  [P in ParameterNames<(typeof catalogs.english)[K]>]: string | number | bigint;
};

/** Keys suitable for labels and other copy that takes no parameters. */
export type StaticMessageKey = {
  [K in MessageKey]: keyof MessageParameters<K> extends never ? K : never;
}[MessageKey];

type ParameterizedMessageKey = Exclude<MessageKey, StaticMessageKey>;

type ExactParameters<K extends ParameterizedMessageKey, P extends MessageParameters<K>> = P &
  Record<Exclude<keyof P, keyof MessageParameters<K>>, never>;

export interface Translate {
  (key: StaticMessageKey): string;
  <K extends ParameterizedMessageKey, const P extends MessageParameters<K>>(
    key: K,
    parameters: ExactParameters<K, P>
  ): string;
}

const plurals = {
  short: {
    english: { one: '{count} short', other: '{count} shorts' },
    italian: { one: '{count} short', other: '{count} short' }
  },
  file: {
    english: { one: '{count} file', other: '{count} files' },
    italian: { one: '{count} file', other: '{count} file' }
  },
  line: {
    english: { one: '{count} line', other: '{count} lines' },
    italian: { one: '{count} riga', other: '{count} righe' }
  },
  card: {
    english: { one: '{count} card', other: '{count} cards' },
    italian: { one: '{count} flashcard', other: '{count} flashcard' }
  },
  dueCard: {
    english: { one: '{count} due card', other: '{count} due cards' },
    italian: { one: '{count} flashcard da ripassare', other: '{count} flashcard da ripassare' }
  },
  material: {
    english: { one: '{count} material', other: '{count} materials' },
    italian: { one: '{count} materiale', other: '{count} materiali' }
  },
  source: {
    english: { one: '{count} source', other: '{count} sources' },
    italian: { one: '{count} fonte', other: '{count} fonti' }
  },
  note: {
    english: { one: '{count} note', other: '{count} notes' },
    italian: { one: '{count} nota', other: '{count} note' }
  },
  supportedLanguage: {
    english: { one: '{count} supported language.', other: '{count} supported languages.' },
    italian: { one: '{count} lingua supportata.', other: '{count} lingue supportate.' }
  },
  question: {
    english: { one: '{count} question', other: '{count} questions' },
    italian: { one: '{count} domanda', other: '{count} domande' }
  },
  section: {
    english: { one: '{count} section', other: '{count} sections' },
    italian: { one: '{count} sezione', other: '{count} sezioni' }
  },
  subject: {
    english: { one: '{count} subject', other: '{count} subjects' },
    italian: { one: '{count} materia', other: '{count} materie' }
  },
  page: {
    english: { one: '{count} page', other: '{count} pages' },
    italian: { one: '{count} pagina', other: '{count} pagine' }
  },
  minute: {
    english: { one: 'About {count} min', other: 'About {count} min' },
    italian: { one: 'Circa {count} min', other: 'Circa {count} min' }
  },
  sentence: {
    english: { one: '{count} sentence', other: '{count} sentences' },
    italian: { one: '{count} frase', other: '{count} frasi' }
  },
  sequence: {
    english: { one: '{count} sequence', other: '{count} sequences' },
    italian: { one: '{count} sequenza', other: '{count} sequenze' }
  },
  matchingSet: {
    english: { one: '{count} matching set', other: '{count} matching sets' },
    italian: { one: '{count} serie di abbinamenti', other: '{count} serie di abbinamenti' }
  },
  statement: {
    english: { one: '{count} statement', other: '{count} statements' },
    italian: { one: '{count} affermazione', other: '{count} affermazioni' }
  },
  second: {
    english: { one: '{count} second', other: '{count} seconds' },
    italian: { one: '{count} secondo', other: '{count} secondi' }
  },
  pixel: {
    english: { one: '{count} pixel', other: '{count} pixels' },
    italian: { one: '{count} pixel', other: '{count} pixel' }
  },
  slide: {
    english: { one: '{count} slide', other: '{count} slides' },
    italian: { one: '{count} slide', other: '{count} slide' }
  }
} satisfies Record<string, Record<Locale, Record<'one' | 'other', string>>>;

export type CountKey = keyof typeof plurals;

const pluralRules = {
  english: new Intl.PluralRules('en'),
  italian: new Intl.PluralRules('it')
};

/** Translate without shared mutable language state. Parameters are required by key. */
export function text(locale: Locale, key: StaticMessageKey): string;

export function text<K extends ParameterizedMessageKey, const P extends MessageParameters<K>>(
  locale: Locale,
  key: K,
  parameters: ExactParameters<K, P>
): string;

export function text(
  locale: Locale,
  key: MessageKey,
  parameters?: Record<string, string | number | bigint>
): string {
  return translate(locale, key, parameters);
}

function translate(
  locale: Locale,
  key: MessageKey,
  values?: Record<string, string | number | bigint>
): string {
  return catalogs[locale][key].replace(/\{([^{}]+)\}/g, (_, name: string) => {
    if (!values || !Object.hasOwn(values, name)) {
      throw new TypeError(`Missing parameter "${name}" for message "${key}"`);
    }

    return String(values[name]);
  });
}

const numbers = {
  english: new Intl.NumberFormat('en-US'),
  italian: new Intl.NumberFormat('it-IT')
} as const satisfies Record<Locale, Intl.NumberFormat>;

export function countText(locale: Locale, key: CountKey, count: number): string {
  const category = pluralRules[locale].select(count) === 'one' ? 'one' : 'other';

  return plurals[key][locale][category].replace('{count}', numbers[locale].format(count));
}

/** A synchronous, immutable translator. Methods can safely be destructured. */
export interface Localization {
  readonly locale: Locale;
  readonly t: Translate;
  readonly count: (key: CountKey, value: number) => string;
  readonly number: (value: number | bigint, options?: Intl.NumberFormatOptions) => string;
  /** Unix seconds, matching Study timestamps. Options replace the default medium date and short time styles. */
  readonly date: (unixSeconds: number | bigint, options?: Intl.DateTimeFormatOptions) => string;
}

export function createLocalization(locale: Locale): Localization {
  const language = locale === 'italian' ? 'it-IT' : 'en-US';
  const dateOptions = { dateStyle: 'medium', timeStyle: 'short' } as const;
  const dates = new Intl.DateTimeFormat(language, dateOptions);

  return Object.freeze({
    locale,
    t: (key: MessageKey, parameters?: Record<string, string | number | bigint>) =>
      translate(locale, key, parameters),
    count: (key: CountKey, value: number) => countText(locale, key, value),
    number: (value: number | bigint, options?: Intl.NumberFormatOptions) =>
      (options ? new Intl.NumberFormat(language, options) : numbers[locale]).format(value),
    date: (unixSeconds: number | bigint, options?: Intl.DateTimeFormatOptions) =>
      (options ? new Intl.DateTimeFormat(language, options) : dates).format(
        Number(unixSeconds) * 1000
      )
  });
}
