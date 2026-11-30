import { catalogs } from './catalog.ts';
import type { Locale, MessageKey } from './catalog.ts';
import type { ParameterNames } from './parameters.ts';

const localeCode = (locale: Locale): 'en' | 'it' => (locale === 'italian' ? 'it' : 'en');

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
  en: {
    row_one: '{count} row',
    row_other: '{count} rows',
    column_one: '{count} column',
    column_other: '{count} columns',
    file_one: '{count} file',
    file_other: '{count} files',
    card_one: '{count} card',
    card_other: '{count} cards',
    dueCard_one: '{count} due card',
    dueCard_other: '{count} due cards',
    material_one: '{count} material',
    material_other: '{count} materials',
    source_one: '{count} source',
    source_other: '{count} sources',
    note_one: '{count} note',
    note_other: '{count} notes',
    supportedLanguage_one: '{count} supported language.',
    supportedLanguage_other: '{count} supported languages.',
    reply_one: '{count} reply',
    reply_other: '{count} replies',
    thread_one: '{count} thread',
    thread_other: '{count} threads',
    project_one: '{count} project',
    project_other: '{count} projects',
    result_one: '{count} result ready',
    result_other: '{count} results ready',
    question_one: '{count} question',
    question_other: '{count} questions',
    section_one: '{count} section',
    section_other: '{count} sections',
    subject_one: '{count} subject',
    subject_other: '{count} subjects',
    page_one: '{count} page',
    page_other: '{count} pages',
    minute_one: 'About {count} min',
    minute_other: 'About {count} min',
    sentence_one: '{count} sentence',
    sentence_other: '{count} sentences',
    sequence_one: '{count} sequence',
    sequence_other: '{count} sequences',
    matchingSet_one: '{count} matching set',
    matchingSet_other: '{count} matching sets',
    statement_one: '{count} statement',
    statement_other: '{count} statements',
    second_one: '{count} second',
    second_other: '{count} seconds',
    pixel_one: '{count} pixel',
    pixel_other: '{count} pixels',
    searchResult_one: '{count} result',
    searchResult_other: '{count} results',
    slide_one: '{count} slide',
    slide_other: '{count} slides'
  },
  it: {
    row_one: '{count} riga',
    row_other: '{count} righe',
    column_one: '{count} colonna',
    column_other: '{count} colonne',
    file_one: '{count} file',
    file_other: '{count} file',
    card_one: '{count} flashcard',
    card_other: '{count} flashcard',
    dueCard_one: '{count} flashcard da ripassare',
    dueCard_other: '{count} flashcard da ripassare',
    material_one: '{count} materiale',
    material_other: '{count} materiali',
    source_one: '{count} fonte',
    source_other: '{count} fonti',
    note_one: '{count} nota',
    note_other: '{count} note',
    supportedLanguage_one: '{count} lingua supportata.',
    supportedLanguage_other: '{count} lingue supportate.',
    reply_one: '{count} risposta',
    reply_other: '{count} risposte',
    thread_one: '{count} thread',
    thread_other: '{count} thread',
    project_one: '{count} progetto',
    project_other: '{count} progetti',
    result_one: '{count} risultato pronto',
    result_other: '{count} risultati pronti',
    question_one: '{count} domanda',
    question_other: '{count} domande',
    section_one: '{count} sezione',
    section_other: '{count} sezioni',
    subject_one: '{count} materia',
    subject_other: '{count} materie',
    page_one: '{count} pagina',
    page_other: '{count} pagine',
    minute_one: 'Circa {count} min',
    minute_other: 'Circa {count} min',
    sentence_one: '{count} frase',
    sentence_other: '{count} frasi',
    sequence_one: '{count} sequenza',
    sequence_other: '{count} sequenze',
    matchingSet_one: '{count} serie di abbinamenti',
    matchingSet_other: '{count} serie di abbinamenti',
    statement_one: '{count} affermazione',
    statement_other: '{count} affermazioni',
    second_one: '{count} secondo',
    second_other: '{count} secondi',
    pixel_one: '{count} pixel',
    pixel_other: '{count} pixel',
    searchResult_one: '{count} risultato',
    searchResult_other: '{count} risultati',
    slide_one: '{count} slide',
    slide_other: '{count} slide'
  }
} as const;

export type CountKey = keyof typeof plurals.en extends `${infer Key}_${'one' | 'other'}`
  ? Key
  : never;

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

export function countText(locale: Locale, key: CountKey, count: number): string {
  const category = pluralRules[locale].select(count) === 'one' ? 'one' : 'other';

  return plurals[localeCode(locale)][`${key}_${category}`].replace('{count}', String(count));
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
  const numbers = new Intl.NumberFormat(language);
  const dateOptions = { dateStyle: 'medium', timeStyle: 'short' } as const;
  const dates = new Intl.DateTimeFormat(language, dateOptions);

  return Object.freeze({
    locale,
    t: (key: MessageKey, parameters?: Record<string, string | number | bigint>) =>
      translate(locale, key, parameters),
    count: (key: CountKey, value: number) => countText(locale, key, value),
    number: (value: number | bigint, options?: Intl.NumberFormatOptions) =>
      (options ? new Intl.NumberFormat(language, options) : numbers).format(value),
    date: (unixSeconds: number | bigint, options?: Intl.DateTimeFormatOptions) =>
      (options ? new Intl.DateTimeFormat(language, options) : dates).format(
        Number(unixSeconds) * 1000
      )
  });
}
