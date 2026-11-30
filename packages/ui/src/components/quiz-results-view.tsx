import { useState, useId } from 'react';
import type { ReactNode } from 'react';

import { NextButton, PreviousButton } from '#ui/components/navigation-button.tsx';
import { Practice } from '#ui/components/practice.tsx';
import { SelectionSurface as Surface } from '#ui/components/selection.tsx';

import { MatchingReviewView as MatchingReview } from './matching-review-view';
import { OrderingResultView as OrderingResult } from './ordering-result-view';
import { usePracticePresentation } from './practice-presentation';
import type { PracticeResultsModel } from './practice-question-model';
import { QuizSessionView } from './quiz-session-view';

type Completed = PracticeResultsModel;

type Question = Completed['questions'][number];

/**
 * Reviews persisted completed answers. The page lists every answer under one summary;
 * the history preview steps through them one question at a time.
 */
export function QuizResultsView({
  attempt,
  presentation = 'page',
  back,
  retry
}: {
  attempt: Completed;
  presentation?: 'page' | 'preview';
  back?: ReactNode;
  retry?: ReactNode;
}) {
  if (presentation === 'preview') return <QuizResultsPreview attempt={attempt} />;

  return <QuizResultsPage attempt={attempt} back={back} retry={retry} />;
}

function QuizResultsPage({
  attempt,
  back,
  retry
}: {
  attempt: Completed;
  back?: ReactNode;
  retry?: ReactNode;
}) {
  const { t, answeredCount, correctCount, percentage } = usePracticePresentation();
  const headingId = useId();
  const total = attempt.questions.length;
  const correct = attempt.questions.filter((question) => question.score === 1).length;

  return (
    <QuizSessionView label={answeredCount(total, total)} answered={total} total={total}>
      <Practice.Results aria-labelledby={headingId} data-presentation="page">
        <Practice.StageBody tabIndex={0}>
          <Practice.ResultContent>
            <Practice.ResultSummary>
              <div>
                <h2 id={headingId}>{t('PracticeResults')}</h2>
                <Practice.Muted role="status">
                  {t(attempt.scoring.complete ? 'PracticeResultsReady' : 'PracticeGradingPending')}
                </Practice.Muted>
              </div>
              {attempt.scoring.score === null ? (
                <Practice.ResultVerdict tone="pending">
                  {t('PracticeScorePending')}
                </Practice.ResultVerdict>
              ) : (
                <Practice.Score>
                  <strong>
                    {percentage(attempt.scoring.score)}
                    <span className="sr-only"> {t('PracticeScore')}</span>
                  </strong>
                  <span>{correctCount(correct, total)}</span>
                  <Practice.ResultTally
                    marks={attempt.questions.map((question) => ({
                      key: String(question.id),
                      tone: verdictTone(question)
                    }))}
                  />
                </Practice.Score>
              )}
            </Practice.ResultSummary>
            <Practice.ResultCards>
              {attempt.questions.map((question, index) => (
                <QuizResultCard key={String(question.id)} question={question} index={index} />
              ))}
            </Practice.ResultCards>
          </Practice.ResultContent>
        </Practice.StageBody>
        <Practice.StageFooter data-actions="end">
          {back && <Practice.FooterContext>{back}</Practice.FooterContext>}
          {retry}
        </Practice.StageFooter>
      </Practice.Results>
    </QuizSessionView>
  );
}

/** Summarizes one completed answer: verdict, what was given, what was expected and why. */
function QuizResultCard({ question, index }: { question: Question; index: number }) {
  const { t, questionNumber } = usePracticePresentation();
  const tone = verdictTone(question);
  const note = question.feedback ?? (question.score === 1 ? null : question.explanation);

  return (
    <Practice.ResultCard>
      <Practice.ResultMark tone={tone} label={t(verdict(question))} />
      <Practice.ResultCardBody>
        <Practice.ResultCardKicker>
          {questionNumber(index + 1)} · {t(kindLabel(question.kind))}
        </Practice.ResultCardKicker>
        <Practice.ResultCardPrompt>{question.prompt}</Practice.ResultCardPrompt>
        {question.kind === 'ordering' ? (
          <OrderingResult question={question} />
        ) : question.kind === 'matching' ? (
          <MatchingReview question={question} />
        ) : (
          <ResultFacts question={question} />
        )}
        {note && <Practice.ResultCardNote>{note}</Practice.ResultCardNote>}
      </Practice.ResultCardBody>
    </Practice.ResultCard>
  );
}

type FactQuestion = Exclude<Question, { kind: 'ordering' | 'matching' }>;

/** The learner's answer as text: the picked choices, or the trimmed open answer. */
function givenAnswer(question: FactQuestion, choiceText: (text: string) => string) {
  const { answer } = question;

  if (!('choices' in question)) return answer?.type === 'open' ? (answer.answer?.trim() ?? '') : '';

  return question.choices
    .filter((choice) => answer?.type === 'choice' && answer.choiceIds.includes(choice.id))
    .map((choice) => choiceText(choice.text))
    .join(', ');
}

function ResultFacts({ question }: { question: FactQuestion }) {
  const { t } = usePracticePresentation();
  const choiceText = (text: string) =>
    question.kind === 'true_false' ? t(text === 'true' ? 'PracticeTrue' : 'PracticeFalse') : text;
  const given = givenAnswer(question, choiceText);
  const expected =
    'choices' in question
      ? question.choices
          .filter((choice) => choice.isCorrect)
          .map((choice) => choiceText(choice.text))
          .join(', ')
      : (question.referenceAnswer ?? t('PracticeUngraded'));
  const settled = question.score === 1 || question.score === null;

  return (
    <Practice.ResultFacts>
      <dt>{t('YourAnswer')}</dt>
      <dd data-tone={settled ? undefined : 'incorrect'}>{given || t('PracticeUnanswered')}</dd>
      {!settled && (
        <>
          <dt>{t('RightAnswer')}</dt>
          <dd>{expected}</dd>
        </>
      )}
    </Practice.ResultFacts>
  );
}

/** Steps through completed answers inside the history dialog. */
function QuizResultsPreview({ attempt }: { attempt: Completed }) {
  const { t, questionCount } = usePracticePresentation();
  const [index, setIndex] = useState(0);
  const question = attempt.questions[index];
  const headingId = useId();
  const last = index >= attempt.questions.length - 1;
  const previous = () => setIndex((value) => value - 1);
  const next = () => setIndex((value) => value + 1);

  return (
    <>
      <Surface.Header>
        <Surface.DetailHeading>
          <h2 id={headingId}>{t('PracticeOverallResults')}</h2>
          <Practice.MutedText>
            {questionCount(attempt.questions.length)} ·{' '}
            {t(attempt.scoring.complete ? 'PracticeAttemptCompleted' : 'PracticeGradingPending')}
          </Practice.MutedText>
        </Surface.DetailHeading>
        <OverallScore attempt={attempt} />
      </Surface.Header>
      <Surface.ArchiveFrame>
        <Surface.Scroll>
          <Surface.Body>
            <Practice.Results aria-labelledby={headingId} data-presentation="preview">
              <Practice.StageBody tabIndex={0}>
                <Practice.ResultContent>
                  {question && (
                    <QuizQuestionReviewView
                      key={String(question.id)}
                      question={question}
                      index={index}
                      total={attempt.questions.length}
                    />
                  )}
                </Practice.ResultContent>
              </Practice.StageBody>
            </Practice.Results>
          </Surface.Body>
        </Surface.Scroll>
        <Surface.ArchiveFooter>
          <Surface.ArchiveActions>
            <Practice.FooterContext>
              <PreviousButton
                variant="ghost"
                size="default"
                disabled={index === 0}
                onClick={previous}
                label={t('QuizPrevious')}
              ></PreviousButton>
            </Practice.FooterContext>
            <NextButton
              variant="outline"
              disabled={last}
              onClick={next}
              label={t('PracticeNextQuestion')}
            ></NextButton>
          </Surface.ArchiveActions>
        </Surface.ArchiveFooter>
      </Surface.ArchiveFrame>
    </>
  );
}

/** Separates the learner response, reference, feedback and explanation without offering editable answer fields. */
export function QuizQuestionReviewView({
  question,
  index,
  total
}: {
  question: Question;
  index?: number;
  total?: number;
}) {
  const { t, questionNumber, reviewProgress } = usePracticePresentation();
  const selected = question.answer?.type === 'choice' ? question.answer.choiceIds : [];

  return (
    <Practice.Preview data-results="true">
      {index !== undefined && (
        <Practice.MutedText>
          {questionNumber(index + 1)}
          {total !== undefined && ` · ${reviewProgress(index + 1, total)}`}
        </Practice.MutedText>
      )}
      <Practice.ReviewHeading>
        <Practice.Prompt>{question.prompt}</Practice.Prompt>
        <span
          className={question.score === null ? undefined : 'sr-only'}
          role="status"
          aria-live="polite"
        >
          {t(verdict(question))}
        </span>
      </Practice.ReviewHeading>
      <ResultAnswers question={question} selected={selected} />
      <QuestionNotes question={question} />
    </Practice.Preview>
  );
}

/** Adds reference material below the mounted editor without replacing its controls. */
export function QuizQuestionFeedbackView({ question }: { question: Question }) {
  const { t } = usePracticePresentation();

  return (
    <>
      <span
        className={question.score === null ? undefined : 'sr-only'}
        role="status"
        aria-live="polite"
      >
        {t(verdict(question))}
      </span>
      {question.score !== 1 && question.kind === 'ordering' && (
        <Practice.Ordering
          label={t('RightAnswer')}
          items={question.correctItemIds.map((id) => ({
            key: String(id),
            text: question.items.find((item) => item.id === id)!.text,
            tone: 'correct'
          }))}
        />
      )}
      {question.kind === 'matching' &&
        question.pairs
          .filter((pair) => pair.score !== 1)
          .map((pair) => (
            <Practice.AnswerComparison
              key={pair.termId}
              label={question.terms.find((term) => term.id === pair.termId)!.text}
              tone="correct"
            >
              {question.definitions.find((definition) => definition.id === pair.definitionId)?.text}
            </Practice.AnswerComparison>
          ))}
      {(question.kind === 'open' || question.kind === 'fill_blank') &&
        question.score !== null &&
        question.score !== 1 &&
        question.referenceAnswer && (
          <Practice.AnswerComparison label={t('RightAnswer')} tone="correct">
            {question.referenceAnswer}
          </Practice.AnswerComparison>
        )}
      <QuestionNotes question={question} />
    </>
  );
}

function QuestionNotes({ question }: { question: Question }) {
  const { t } = usePracticePresentation();

  return (
    <>
      {question.feedback && (
        <Practice.ResultNote>
          <h3>{t('PracticeFeedback')}</h3>
          <p>{question.feedback}</p>
        </Practice.ResultNote>
      )}
      <Practice.Explanation>
        <h3>{t('PracticeArchiveExplanation')}</h3>
        <p>{question.explanation}</p>
      </Practice.Explanation>
    </>
  );
}

/** Maps a stored score and answer presence to the shared verdict tone. */
function verdictTone(question: Question) {
  if (question.score === null) return question.answer ? 'pending' : 'unanswered';

  if (question.score === 1) return 'correct';

  return question.score === 0 ? 'incorrect' : 'partial';
}

/** Names each persisted question variant. */
function kindLabel(kind: Question['kind']) {
  const labels = {
    ordering: 'PracticeOrdering',
    matching: 'PracticeMatching',
    true_false: 'PracticeTrueFalse',
    fill_blank: 'PracticeFillBlank',
    open: 'QuestionOpen',
    single_choice: 'QuestionChoice',
    multiple_choice: 'QuestionChoice'
  } as const;

  return labels[kind];
}

/** Chooses localized verdict copy from the stored score and answer presence. */
function verdict(question: Question) {
  if (question.score === null) return question.answer ? 'PracticeUngraded' : 'PracticeUnanswered';

  if (question.score === 1) return 'VerdictCorrect';

  return question.score === 0 ? 'VerdictIncorrect' : 'VerdictPartly';
}

/** Displays a percentage only when the attempt exposes a score; otherwise identifies pending scoring. */
function OverallScore({ attempt }: { attempt: Completed }) {
  const { t, percentage } = usePracticePresentation();

  if (attempt.scoring.score === null)
    return (
      <Practice.ResultVerdict tone="pending">{t('PracticeScorePending')}</Practice.ResultVerdict>
    );

  return (
    <Practice.Score>
      {percentage(attempt.scoring.score)}
      <span>{t('PracticeScore')}</span>
    </Practice.Score>
  );
}

/** Renders each completed answer variant within the shared compact comparison presentation. */
function ResultAnswers({
  question,
  selected
}: {
  question: Question;
  selected: Extract<Question['answer'], { type: 'choice' }>['choiceIds'];
}) {
  const { t } = usePracticePresentation();
  const groupName = useId();

  return (
    <>
      {question.kind === 'ordering' ? (
        <OrderingResult question={question} />
      ) : question.kind === 'matching' ? (
        <MatchingReview question={question} />
      ) : !('choices' in question) ? (
        <TextResultAnswers question={question} />
      ) : (
        <Practice.Answers aria-label={t('YourAnswer')}>
          {question.choices.map((choice, position) => (
            <Practice.ChoiceOption
              key={String(choice.id)}
              type={question.kind === 'multiple_choice' ? 'checkbox' : 'radio'}
              name={groupName}
              text={
                question.kind === 'true_false'
                  ? t(choice.text === 'true' ? 'PracticeTrue' : 'PracticeFalse')
                  : choice.text
              }
              number={position + 1}
              selected={selected.includes(choice.id)}
              disabled
              readOnly
              tone={
                choice.isCorrect
                  ? 'correct'
                  : selected.includes(choice.id)
                    ? 'incorrect'
                    : undefined
              }
              status={
                choice.isCorrect
                  ? t('RightAnswer')
                  : selected.includes(choice.id)
                    ? t('YourAnswer')
                    : undefined
              }
            />
          ))}
        </Practice.Answers>
      )}
    </>
  );
}

function TextResultAnswers({
  question
}: {
  question: Extract<Question, { kind: 'open' | 'fill_blank' }>;
}) {
  const { t } = usePracticePresentation();

  return (
    <Practice.OpenAnswers>
      <Practice.AnswerComparison
        label={t('YourAnswer')}
        tone={question.score === null ? undefined : question.score === 1 ? 'correct' : 'incorrect'}
      >
        {question.answer?.type === 'open' && question.answer.answer?.trim()
          ? question.answer.answer
          : t('PracticeUnanswered')}
      </Practice.AnswerComparison>
      {question.score !== 1 && (
        <Practice.AnswerComparison
          label={t('RightAnswer')}
          tone={question.referenceAnswer === null ? undefined : 'correct'}
        >
          {question.referenceAnswer ?? t('PracticeUngraded')}
        </Practice.AnswerComparison>
      )}
    </Practice.OpenAnswers>
  );
}
