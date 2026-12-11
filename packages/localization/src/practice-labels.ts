import type { Locale } from './catalog.ts';
import {
  answeredCount,
  cardsReviewed,
  correctCount,
  questionCount,
  questionNumber,
  pickAnswerHint,
  questionProgress,
  reviewProgress
} from './counts.ts';
import { createLocalization } from './i18n.ts';

/** Localized copy and number formatting for the shared practice presentations. */
export function createPracticePresentation(locale: Locale) {
  const { t } = createLocalization(locale);
  const percentage = new Intl.NumberFormat(locale === 'italian' ? 'it' : 'en', {
    style: 'percent',
    maximumFractionDigits: 0
  });

  return {
    t,
    questionNumber: (index: number) => questionNumber(locale, index),
    reviewProgress: (completed: number, total: number) => reviewProgress(locale, completed, total),
    questionProgress: (index: number, total: number) => questionProgress(locale, index, total),
    cardsReviewed: (completed: number, total: number) => cardsReviewed(locale, completed, total),
    pickAnswerHint: (choices: number) => pickAnswerHint(locale, choices),
    questionCount: (count: number) => questionCount(locale, count),
    correctCount: (correct: number, total: number) => correctCount(locale, correct, total),
    answeredCount: (answered: number, total: number) => answeredCount(locale, answered, total),
    percentage: (score: number) => percentage.format(score)
  };
}
