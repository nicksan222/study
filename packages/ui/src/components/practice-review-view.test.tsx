import { fireEvent, render, screen, within } from '@testing-library/react';
import { test, vi, expect } from 'vite-plus/test';

import { FlashcardReviewView } from './flashcard-review-view';
import { PracticePresentationProvider } from './practice-presentation';
import type { PracticePresentation } from './practice-presentation';
import type { PracticeResultsModel } from './practice-question-model';
import { QuizResultsView } from './quiz-results-view';

const presentation: PracticePresentation = {
  t: (key) => key,
  questionNumber: String,
  questionCount: String,
  correctCount: (a, b) => `${a}/${b} correct`,
  answeredCount: (a, b) => `${a}/${b} answered`,
  pickAnswerHint: String,
  questionProgress: (a, b) => `${a}/${b}`,
  cardsReviewed: (a, b) => `${a}/${b}`,
  reviewProgress: (a, b) => `${a}/${b}`,
  percentage: (value) => `${value * 100}%`
};

test('the shared card reveals, rates, blocks pending shortcuts and restarts completion', () => {
  const reveal = vi.fn();
  const rate = vi.fn();
  const restart = vi.fn();
  const view = (revealed: boolean, pending: boolean, complete = false) => (
    <PracticePresentationProvider value={presentation}>
      <FlashcardReviewView
        card={complete ? undefined : { key: 'card', front: 'Question', back: 'Answer' }}
        revealed={revealed}
        pending={pending}
        completed={complete ? 1 : 0}
        total={1}
        reveal={reveal}
        rate={rate}
        restart={restart}
      />
    </PracticePresentationProvider>
  );
  const mounted = render(view(false, false));

  expect(screen.queryByText('Answer')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /ShowAnswer/ }));
  expect(reveal).toHaveBeenCalledOnce();
  mounted.rerender(view(true, false));
  expect(screen.getByText('Answer')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /RateGood/ }));
  expect(rate).toHaveBeenCalledWith('good');
  mounted.rerender(view(true, true));
  expect(screen.getByRole('button', { name: /RateGood/ })).toBeDisabled();
  fireEvent.keyDown(screen.getByText('Question').closest('[tabindex]')!, { key: '1' });
  expect(rate).toHaveBeenCalledTimes(1);
  mounted.rerender(view(false, false, true));
  fireEvent.click(screen.getByRole('button', { name: /PracticeReviewAgain/ }));
  expect(restart).toHaveBeenCalledOnce();
});

const pending: PracticeResultsModel = {
  scoring: { complete: false, score: null },
  questions: [
    {
      id: 1n,
      kind: 'open',
      prompt: 'First',
      answer: { type: 'open', answer: 'Learner' },
      referenceAnswer: 'Reference',
      explanation: 'Why',
      feedback: null,
      score: null
    },
    {
      id: 2n,
      kind: 'fill_blank',
      prompt: 'Second',
      answer: null,
      referenceAnswer: 'Word',
      explanation: 'Why again',
      feedback: null,
      score: null
    }
  ]
};

test('the results page lists every stored answer and preserves pending grading', () => {
  render(
    <PracticePresentationProvider value={presentation}>
      <QuizResultsView attempt={pending} />
    </PracticePresentationProvider>
  );
  expect(screen.getByText('PracticeScorePending')).toBeVisible();
  expect(screen.getByText('Learner')).toBeVisible();
  expect(screen.getByText('Second')).toBeVisible();
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByText('PracticeUngraded')).toBeInTheDocument();
  expect(screen.getAllByText('PracticeUnanswered')).toHaveLength(2);
  expect(screen.queryByText('RightAnswer')).toBeNull();
  expect(screen.queryByRole('button', { name: 'PracticeNextQuestion' })).toBeNull();
});

test.each(['page', 'preview'] as const)(
  'the %s tells answers that will not be graded from ones still on their way',
  (presentationKind) => {
    const view = (notGraded: bigint[], pausedLabel?: string) => (
      <PracticePresentationProvider value={presentation}>
        <QuizResultsView
          attempt={pending}
          presentation={presentationKind}
          grading={{
            notice: <p>Notice</p>,
            notGradedLabel: 'Not graded',
            notGraded: new Set(notGraded),
            pausedLabel
          }}
        />
      </PracticePresentationProvider>
    );
    const mounted = render(view([]));

    expect(screen.getByText('Notice')).toBeVisible();
    expect(screen.getByText('PracticeUngraded')).toBeInTheDocument();
    expect(screen.getByText('PracticeScorePending')).toBeVisible();
    expect(screen.getByText(/PracticeGradingPending/)).toBeVisible();

    mounted.rerender(view([], 'Paused'));
    expect(screen.getAllByText('Paused').length).toBeGreaterThan(1);
    expect(screen.queryByText('PracticeUngraded')).toBeNull();
    expect(screen.queryByText('PracticeScorePending')).toBeNull();
    expect(screen.queryByText(/PracticeGradingPending/)).toBeNull();

    mounted.rerender(view([1n]));
    expect(screen.getByText('Notice')).toBeVisible();
    expect(screen.getAllByText('Not graded')).toHaveLength(2);
    expect(screen.getAllByText('Not graded')[0]!.closest('[data-tone]')).toHaveAttribute(
      'data-tone',
      'ungraded'
    );
    expect(screen.queryByText('PracticeUngraded')).toBeNull();
    expect(screen.queryByText('PracticeScorePending')).toBeNull();
    expect(screen.queryByText(/PracticeGradingPending/)).toBeNull();
  }
);

test('the results page compares wrong answers and explains only what was missed', () => {
  render(
    <PracticePresentationProvider value={presentation}>
      <QuizResultsView
        attempt={{
          scoring: { complete: true, score: 0.5 },
          questions: [
            {
              id: 1n,
              kind: 'true_false',
              prompt: 'Right one',
              choices: [
                { id: 1n, text: 'true', isCorrect: true },
                { id: 2n, text: 'false', isCorrect: false }
              ],
              answer: { type: 'choice', choiceIds: [1n] },
              explanation: 'Already known',
              feedback: null,
              score: 1
            },
            {
              id: 2n,
              kind: 'single_choice',
              prompt: 'Wrong one',
              choices: [
                { id: 3n, text: 'Picked', isCorrect: false },
                { id: 4n, text: 'Expected', isCorrect: true }
              ],
              answer: { type: 'choice', choiceIds: [3n] },
              explanation: 'Because of this',
              feedback: null,
              score: 0
            }
          ]
        }}
      />
    </PracticePresentationProvider>
  );
  const [right, wrong] = screen.getAllByRole('listitem');

  expect(screen.getByText('1/2 correct')).toBeVisible();
  expect(within(right!).getByText('PracticeTrue')).toBeVisible();
  expect(within(right!).queryByText('RightAnswer')).toBeNull();
  expect(within(right!).queryByText('Already known')).toBeNull();
  expect(within(wrong!).getByText('Picked')).toBeVisible();
  expect(within(wrong!).getByText('Expected')).toBeVisible();
  expect(within(wrong!).getByText('Because of this')).toBeVisible();
});

test('the history preview steps through stored answers', () => {
  render(
    <PracticePresentationProvider value={presentation}>
      <QuizResultsView attempt={pending} presentation="preview" />
    </PracticePresentationProvider>
  );
  expect(screen.getByText('Learner')).toBeVisible();
  expect(screen.getByRole('button', { name: 'QuizPrevious' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'PracticeNextQuestion' }));
  expect(screen.getByText('Second')).toBeVisible();
  expect(screen.getByRole('button', { name: 'PracticeNextQuestion' })).toBeDisabled();
});

test('separate result views preserve their selected answer for the same question', () => {
  const attempt: PracticeResultsModel = {
    scoring: { complete: true, score: 1 },
    questions: [
      {
        id: 1n,
        kind: 'single_choice',
        prompt: 'Question',
        choices: [
          { id: 1n, text: 'Selected', isCorrect: true },
          { id: 2n, text: 'Alternative', isCorrect: false }
        ],
        answer: { type: 'choice', choiceIds: [1n] },
        explanation: 'Explanation',
        feedback: null,
        score: 1
      }
    ]
  };

  render(
    <PracticePresentationProvider value={presentation}>
      <QuizResultsView attempt={attempt} presentation="preview" />
      <QuizResultsView attempt={attempt} presentation="preview" />
    </PracticePresentationProvider>
  );
  const selected = screen.getAllByRole('radio', { name: /Selected/ });

  expect(selected).toHaveLength(2);
  expect(selected[0]).not.toHaveAttribute('name', selected[1]!.getAttribute('name'));

  for (const answer of selected) expect(answer).toBeChecked();
});
