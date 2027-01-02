import { useState, useId } from 'react';
import type { ReactNode } from 'react';

import { NextButton, PreviousButton } from '#ui/components/navigation-button.tsx';
import { Practice } from '#ui/components/practice.tsx';
import { SelectionSurface as Surface } from '#ui/components/selection.tsx';

import { MatchingReviewView as MatchingReview } from './matching-review-view';
import { OrderingResultView as OrderingResult, OrderingRightAnswer } from './ordering-result-view';
import { choiceText, questionKindCopy, usePracticePresentation } from './practice-presentation';
import type { PracticeResultsModel } from './practice-question-model';
import { QuizSessionView } from './quiz-session-view';

type Completed = PracticeResultsModel;

type Question = Completed['questions'][number];

const verdictLabels = {
  pending: 'PracticeUngraded',
  unanswered: 'PracticeUnanswered',
  correct: 'VerdictCorrect',
  incorrect: 'VerdictIncorrect',
  partial: 'VerdictPartly'
} as const satisfies Record<ReturnType<typeof verdictTone>, string>;

/** Why written answers are not being graded. Without it, ungraded answers are still on their way. */
interface QuizGradingBlock {
  notice: ReactNode;
  /** Names an answer whose grade will not arrive, and the score that depends on it. */
  notGradedLabel: string;
  notGraded: ReadonlySet<bigint>;
  /** Names answers that wait for more than time, and the score that depends on them. */
  pausedLabel?: string;
}

/**
 * Reviews persisted completed answers. The page lists every answer under one summary;
 * the history preview steps through them one question at a time.
 */
export function QuizResultsView({
  attempt,
  presentation = 'page',
  grading,
  back,
  retry
}: {
  attempt: Completed;
  presentation?: 'page' | 'preview';
  grading?: QuizGradingBlock;
  back?: ReactNode;
  retry?: ReactNode;
}) {
  if (presentation === 'preview') return <QuizResultsPreview attempt={attempt} grading={grading} />;

  return <QuizResultsPage attempt={attempt} grading={grading} back={back} retry={retry} />;
}

function QuizResultsPage({
  attempt,
  grading,
  back,
  retry
}: {
  attempt: Completed;
  grading?: QuizGradingBlock;
  back?: ReactNode;
  retry?: ReactNode;
}) {
  const { t, answeredCount, correctCount, percentage } = usePracticePresentation();
  const headingId = useId();
  const held = heldScore(attempt, grading);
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
                {!held && (
                  <Practice.Muted role="status">
                    {t(
                      attempt.scoring.complete ? 'PracticeResultsReady' : 'PracticeGradingPending'
                    )}
                  </Practice.Muted>
                )}
              </div>
              {attempt.scoring.score === null ? (
                <Practice.ResultVerdict tone={held?.tone ?? 'pending'}>
                  {held?.label ?? t('PracticeScorePending')}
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
            {grading?.notice}
            <Practice.ResultCards>
              {attempt.questions.map((question, index) => (
                <QuizResultCard
                  key={String(question.id)}
                  question={question}
                  index={index}
                  held={heldGrade(question, grading)}
                />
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
function QuizResultCard({
  question,
  index,
  held
}: {
  question: Question;
  index: number;
  held?: HeldGrade;
}) {
  const { t, questionNumber } = usePracticePresentation();
  const tone = verdictTone(question);
  const note = question.feedback ?? (question.score === 1 ? null : question.explanation);

  return (
    <Practice.ResultCard>
      <Practice.ResultMark
        tone={held?.tone ?? tone}
        label={held?.label ?? t(verdictLabels[tone])}
      />
      <Practice.ResultCardBody>
        <Practice.ResultCardKicker>
          {questionNumber(index + 1)} · {t(questionKindCopy[question.kind].label)}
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
  const displayChoice = (text: string) => choiceText(t, question.kind, text);
  const given = givenAnswer(question, displayChoice);
  const expected =
    'choices' in question
      ? question.choices
          .filter((choice) => choice.isCorrect)
          .map((choice) => displayChoice(choice.text))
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
function QuizResultsPreview({
  attempt,
  grading
}: {
  attempt: Completed;
  grading?: QuizGradingBlock;
}) {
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
            {questionCount(attempt.questions.length)}
            {!heldScore(attempt, grading) &&
              ` · ${t(attempt.scoring.complete ? 'PracticeAttemptCompleted' : 'PracticeGradingPending')}`}
          </Practice.MutedText>
        </Surface.DetailHeading>
        <OverallScore attempt={attempt} grading={grading} />
      </Surface.Header>
      <Surface.ArchiveFrame>
        <Surface.Scroll>
          <Surface.Body>
            <Practice.Results aria-labelledby={headingId} data-presentation="preview">
              <Practice.StageBody tabIndex={0}>
                <Practice.ResultContent>
                  {grading?.notice}
                  {question && (
                    <QuizQuestionReviewView
                      key={String(question.id)}
                      question={question}
                      index={index}
                      total={attempt.questions.length}
                      heldLabel={heldGrade(question, grading)?.label}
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
function QuizQuestionReviewView({
  question,
  index,
  total,
  heldLabel
}: {
  question: Question;
  index?: number;
  total?: number;
  heldLabel?: string;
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
          {heldLabel ?? t(verdictLabels[verdictTone(question)])}
        </span>
      </Practice.ReviewHeading>
      <ResultAnswers question={question} selected={selected} heldLabel={heldLabel} />
      <QuestionNotes question={question} />
    </Practice.Preview>
  );
}

/** Adds reference material below the mounted editor without replacing its controls. */
export function QuizQuestionFeedbackView({
  question,
  heldLabel
}: {
  question: Question;
  heldLabel?: string;
}) {
  const { t } = usePracticePresentation();

  return (
    <>
      <span
        className={question.score === null ? undefined : 'sr-only'}
        role="status"
        aria-live="polite"
      >
        {heldLabel ?? t(verdictLabels[verdictTone(question)])}
      </span>
      <ExpectedAnswer question={question} />
      <QuestionNotes question={question} />
    </>
  );
}

/** The right answer, or its missed parts, for an answer whose grade shows it fell short. */
function ExpectedAnswer({ question }: { question: Question }) {
  const { t } = usePracticePresentation();

  if (question.kind === 'matching')
    return question.pairs
      .filter((pair) => pair.score !== 1)
      .map((pair) => (
        <Practice.AnswerComparison
          key={pair.termId}
          label={question.terms.find((term) => term.id === pair.termId)!.text}
          tone="correct"
        >
          {question.definitions.find((definition) => definition.id === pair.definitionId)?.text}
        </Practice.AnswerComparison>
      ));

  if (question.score === 1) return null;

  if (question.kind === 'ordering') return <OrderingRightAnswer question={question} />;

  if (question.score === null || !('referenceAnswer' in question) || !question.referenceAnswer)
    return null;

  return (
    <Practice.AnswerComparison label={t('RightAnswer')} tone="correct">
      {question.referenceAnswer}
    </Practice.AnswerComparison>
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

interface HeldGrade {
  tone: 'ungraded' | 'pending';
  label: string;
}

/** Replaces the verdict of an answer whose grade is not on its way: it stopped, or it is paused. */
function heldGrade(question: Question, grading?: QuizGradingBlock): HeldGrade | undefined {
  if (!grading || verdictTone(question) !== 'pending') return undefined;

  if (grading.notGraded.has(question.id))
    return { tone: 'ungraded', label: grading.notGradedLabel };

  return grading.pausedLabel ? { tone: 'pending', label: grading.pausedLabel } : undefined;
}

/** Replaces the pending score once no missing grade is on its way. A pause comes first: it can end. */
function heldScore(attempt: Completed, grading?: QuizGradingBlock) {
  const held = attempt.questions
    .filter((question) => verdictTone(question) === 'pending')
    .map((question) => heldGrade(question, grading));

  return held.every(Boolean)
    ? (held.find((grade) => grade?.tone === 'pending') ?? held[0])
    : undefined;
}

/** Displays a percentage only when the attempt exposes a score; otherwise identifies pending scoring. */
function OverallScore({ attempt, grading }: { attempt: Completed; grading?: QuizGradingBlock }) {
  const { t, percentage } = usePracticePresentation();
  const held = heldScore(attempt, grading);

  if (attempt.scoring.score === null)
    return (
      <Practice.ResultVerdict tone={held?.tone ?? 'pending'}>
        {held?.label ?? t('PracticeScorePending')}
      </Practice.ResultVerdict>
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
  selected,
  heldLabel
}: {
  question: Question;
  selected: Extract<Question['answer'], { type: 'choice' }>['choiceIds'];
  heldLabel?: string;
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
        <TextResultAnswers question={question} heldLabel={heldLabel} />
      ) : (
        <Practice.Answers aria-label={t('YourAnswer')}>
          {question.choices.map((choice, position) => (
            <Practice.ChoiceOption
              key={String(choice.id)}
              type={question.kind === 'multiple_choice' ? 'checkbox' : 'radio'}
              name={groupName}
              text={choiceText(t, question.kind, choice.text)}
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
  question,
  heldLabel
}: {
  question: Extract<Question, { kind: 'open' | 'fill_blank' }>;
  heldLabel?: string;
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
          {question.referenceAnswer ?? heldLabel ?? t('PracticeUngraded')}
        </Practice.AnswerComparison>
      )}
    </Practice.OpenAnswers>
  );
}
