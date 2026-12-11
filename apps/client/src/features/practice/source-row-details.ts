import { age } from '@study/localization';

import { useI18n } from '#client/lib/i18n.tsx';

/** Source search matches a case-insensitive substring of the visible title. */
export function matchesSourceQuery(title: string, query: string) {
  return !query || title.toLocaleLowerCase().includes(query);
}

/** Relative age for a source row detail line, e.g. "Edited 2h ago". */
export function useSourceAge(now: number) {
  const { t, locale } = useI18n();

  return (
    at: bigint,
    label: 'PracticeSourceEdited' | 'PracticeSourceGenerated',
    recent: 'PracticeSourceEditedNow' | 'PracticeSourceGeneratedNow'
  ) => {
    const seconds = Math.max(0, now - Number(at));

    return seconds < 60 ? t(recent) : t(label, { age: age(locale, seconds) });
  };
}
