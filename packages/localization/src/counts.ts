import type { Locale } from './catalog.ts';
import { countText } from './i18n.ts';

export const cardCount = (l: Locale, n: number) => countText(l, 'card', n);

export const sourceCount = (l: Locale, n: number) => countText(l, 'source', n);

export const reviewProgress = (l: Locale, n: number, t: number) =>
  `${n} ${l === 'english' ? 'of' : 'di'} ${t}`;

export const questionNumber = (l: Locale, n: number) =>
  `${l === 'english' ? 'Question' : 'Domanda'} ${n}`;

export const questionProgress = (l: Locale, n: number, t: number) =>
  `${l === 'english' ? 'Question' : 'Domanda'} ${reviewProgress(l, n, t)}`;

export const correctCount = (l: Locale, n: number, t: number) =>
  `${reviewProgress(l, n, t)} ${l === 'english' ? 'correct' : n === 1 ? 'corretta' : 'corrette'}`;

export const answeredCount = (l: Locale, n: number, t: number) =>
  `${reviewProgress(l, n, t)} ${l === 'english' ? 'answered' : n === 1 ? 'risposta' : 'risposte'}`;

export const cardsReviewed = (l: Locale, n: number, t: number) =>
  `${reviewProgress(l, n, t)} ${l === 'english' ? 'reviewed' : 'ripassate'}`;

export const pickAnswerHint = (l: Locale, n: number) =>
  l === 'english' ? `Pick an answer, or press 1–${n}.` : `Scegli una risposta o premi 1–${n}.`;

export const questionCount = (l: Locale, n: number) => countText(l, 'question', n);
