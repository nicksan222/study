import type { Locale } from './catalog.ts';
import { countText, text } from './i18n.ts';

export const cardCount = (l: Locale, n: number) => countText(l, 'card', n);

export const sourceCount = (l: Locale, n: number) => countText(l, 'source', n);

export const reviewProgress = (locale: Locale, completed: number, total: number) =>
  text(locale, 'PracticeReviewPosition', { completed, total });

export const questionNumber = (locale: Locale, index: number) =>
  text(locale, 'PracticeQuestionNumber', { index });

export const questionProgress = (locale: Locale, index: number, total: number) =>
  text(locale, 'PracticeQuestionPosition', { index, total });

export const correctCount = (locale: Locale, correct: number, total: number) =>
  text(locale, correct === 1 ? 'PracticeCorrectCountOne' : 'PracticeCorrectCountOther', {
    correct,
    total
  });

export const answeredCount = (locale: Locale, answered: number, total: number) =>
  text(locale, answered === 1 ? 'PracticeAnsweredCountOne' : 'PracticeAnsweredCountOther', {
    answered,
    total
  });

export const cardsReviewed = (locale: Locale, completed: number, total: number) =>
  text(locale, 'PracticeCardsReviewedCount', { completed, total });

export const pickAnswerHint = (locale: Locale, choices: number) =>
  text(locale, 'PracticePickAnswerHint', { choices });

export const questionCount = (l: Locale, n: number) => countText(l, 'question', n);
