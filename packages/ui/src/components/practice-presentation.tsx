import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';

import type { PracticeQuestionModel } from './practice-question-model';

type PracticeMessageKey =
  | 'CardBack'
  | 'LibraryRefresh'
  | 'LoadingStudy'
  | 'PracticeActionError'
  | 'PracticeAllAnswered'
  | 'PracticeAnswerPlaceholder'
  | 'PracticeAnswerSaved'
  | 'PracticePressEnterToCheck'
  | 'PracticeArchiveExplanation'
  | 'PracticeAttemptCompleted'
  | 'PracticeFalse'
  | 'PracticeFeedback'
  | 'PracticeFillBlank'
  | 'PracticeFillBlankHint'
  | 'PracticeFillBlankPlaceholder'
  | 'PracticeFinishHint'
  | 'PracticeFinishQuiz'
  | 'PracticeGradingPending'
  | 'PracticeLastQuestion'
  | 'PracticeMatching'
  | 'PracticeMatchingChoose'
  | 'PracticeMatchingHint'
  | 'PracticeMoveDown'
  | 'PracticeMoveUp'
  | 'PracticeMultipleHint'
  | 'PracticeNextQuestion'
  | 'PracticeNothingDue'
  | 'PracticeNothingDueHint'
  | 'PracticeOpenHint'
  | 'PracticeOrdering'
  | 'PracticeOrderingHint'
  | 'PracticeOverallResults'
  | 'PracticeProgress'
  | 'PracticeQuestionOutline'
  | 'PracticeQuizIntro'
  | 'PracticeQuizOverview'
  | 'PracticeQuizSaveHint'
  | 'PracticeRateHint'
  | 'PracticeRecallHint'
  | 'PracticeReplayFlashcards'
  | 'PracticeResults'
  | 'PracticeResultsReady'
  | 'PracticeReviewAgain'
  | 'PracticeReviewComplete'
  | 'PracticeReviewProgress'
  | 'PracticeReviewSaved'
  | 'PracticeSaving'
  | 'PracticeScore'
  | 'PracticeScorePending'
  | 'PracticeSingleHint'
  | 'PracticeSpaceKey'
  | 'PracticeStartQuiz'
  | 'PracticeStarting'
  | 'PracticeTrue'
  | 'PracticeTrueFalse'
  | 'PracticeTrueFalseHint'
  | 'PracticeTryAgain'
  | 'PracticeUnanswered'
  | 'PracticeUngraded'
  | 'QuestionChoice'
  | 'QuestionOpen'
  | 'QuizBackToReview'
  | 'QuizEditAnswer'
  | 'QuizNoMatchingQuestions'
  | 'QuizPrevious'
  | 'QuizReviewAnswers'
  | 'RateAgain'
  | 'RateEasy'
  | 'RateGood'
  | 'RateHard'
  | 'RightAnswer'
  | 'ShowAnswer'
  | 'StudyLoadError'
  | 'SubmitAnswer'
  | 'VerdictCorrect'
  | 'VerdictIncorrect'
  | 'VerdictPartly'
  | 'YourAnswer';

type QuestionKind = PracticeQuestionModel['kind'];

export const questionKindCopy = {
  single_choice: { label: 'QuestionChoice', hint: 'PracticeSingleHint' },
  multiple_choice: { label: 'QuestionChoice', hint: 'PracticeMultipleHint' },
  true_false: { label: 'PracticeTrueFalse', hint: 'PracticeTrueFalseHint' },
  open: { label: 'QuestionOpen', hint: 'PracticeOpenHint' },
  fill_blank: { label: 'PracticeFillBlank', hint: 'PracticeFillBlankHint' },
  matching: { label: 'PracticeMatching', hint: 'PracticeMatchingHint' },
  ordering: { label: 'PracticeOrdering', hint: 'PracticeOrderingHint' }
} as const satisfies Record<QuestionKind, { label: PracticeMessageKey; hint: PracticeMessageKey }>;

/** Localize canonical truth tokens while preserving source-authored choice text. */
export function choiceText(t: PracticePresentation['t'], kind: QuestionKind, text: string) {
  return kind === 'true_false' ? t(text === 'true' ? 'PracticeTrue' : 'PracticeFalse') : text;
}

export interface PracticePresentation {
  t: (key: PracticeMessageKey) => string;
  questionNumber: (index: number) => string;
  reviewProgress: (completed: number, total: number) => string;
  questionProgress: (index: number, total: number) => string;
  cardsReviewed: (completed: number, total: number) => string;
  pickAnswerHint: (choices: number) => string;
  questionCount: (count: number) => string;
  correctCount: (correct: number, total: number) => string;
  answeredCount: (answered: number, total: number) => string;
  percentage: (score: number) => string;
}

const Context = createContext<PracticePresentation | null>(null);

/** Supplies localized display copy without binding presentation to an application runtime. */
export function PracticePresentationProvider({
  value,
  children
}: {
  value: PracticePresentation;
  children: ReactNode;
}) {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function usePracticePresentation() {
  const value = useContext(Context);

  if (!value) throw new Error('PracticePresentationProvider is required');

  return value;
}
