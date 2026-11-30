import {
  MoveUpIcon,
  MoveDownIcon,
  CorrectIcon,
  IncorrectIcon,
  PartiallyCorrectIcon,
  AwaitingGradeIcon,
  UnansweredIcon
} from '@study/icons';
import { createContext, useContext, useId } from 'react';
import type { ReactNode, ComponentProps } from 'react';
import { createPortal } from 'react-dom';

import { Button } from './button';
import { semanticPart } from './semantic-part';
import { observeVisualViewport } from './visual-viewport';

const ExamPageSurface = semanticPart('section', 'study-exam-page');

function fitExamPage(element: HTMLElement | null) {
  const parent = element?.parentElement;

  if (!element || !parent) return;

  return observeVisualViewport(parent, (viewport, zoom) => {
    const { top, left } = parent.getBoundingClientRect();
    const x = Math.max(0, viewport.offsetLeft - left);
    const y = Math.max(0, viewport.offsetTop - top);
    const width = Math.max(0, viewport.offsetLeft + viewport.width - left - x);
    const height = Math.max(0, viewport.offsetTop + viewport.height - top - y);

    element.style.setProperty('--exam-viewport-width', `${width / zoom}px`);
    element.style.setProperty('--exam-viewport-height', `${height / zoom}px`);
    element.style.setProperty('--exam-viewport-left', `${x / zoom}px`);
    element.style.setProperty('--exam-viewport-top', `${y / zoom}px`);
  });
}

function ExamPage(props: ComponentProps<'section'>) {
  return <ExamPageSurface {...props} ref={fitExamPage} />;
}

const TopbarTarget = createContext<HTMLElement | null>(null);

/** Shows session progress in the workspace topbar when one provides a slot, else above the session. */
function SessionProgress({
  label,
  status,
  topbarLabel,
  compactLabel,
  value,
  max,
  progressLabel
}: {
  label: string;
  status: string;
  topbarLabel: string;
  compactLabel: string;
  value: number;
  max: number;
  progressLabel: string;
}) {
  const target = useContext(TopbarTarget);
  const bar = (
    <progress
      className="study-practice-progress"
      max={max}
      value={value}
      aria-label={progressLabel}
    />
  );

  if (!target)
    return (
      <>
        <div className="study-practice-progress-heading">
          <span>{label}</span>
          <span>{status}</span>
        </div>
        {bar}
      </>
    );

  return createPortal(
    <span className="study-practice-topbar-progress">
      <span className="study-practice-topbar-progress-label">{topbarLabel}</span>
      <span aria-hidden="true" className="study-practice-topbar-progress-compact">
        {compactLabel}
      </span>
      {bar}
    </span>,
    target
  );
}

export const Practice = {
  TopbarTarget: TopbarTarget.Provider,
  TopbarSlot: semanticPart('span', 'study-practice-topbar-slot'),
  SessionProgress,
  Ordering,
  MatchingRow: semanticPart('div', 'study-practice-matching-row'),
  MatchingReview: semanticPart('div', 'study-practice-matching-review'),
  OutlineItems,
  ChoiceOption,
  AnswerComparison,
  ResultVerdict,
  ResultMark,
  ResultSummary: semanticPart('div', 'study-practice-result-summary'),
  ResultTally,
  ResultCards: semanticPart('ol', 'study-practice-result-cards'),
  ResultCard: semanticPart('li', 'study-practice-result-card'),
  ResultCardBody: semanticPart('div', 'study-practice-result-card-body'),
  ResultCardKicker: semanticPart('p', 'study-practice-result-card-kicker'),
  ResultCardPrompt: semanticPart('h3', 'study-practice-result-card-prompt'),
  ResultFacts: semanticPart('dl', 'study-practice-result-facts'),
  ResultCardNote: semanticPart('p', 'study-practice-result-card-note'),
  ResultNote: semanticPart('div', 'study-practice-result-note'),
  OpenAnswers: semanticPart('div', 'study-practice-open-answers'),
  Preview: semanticPart('section', 'study-practice-preview'),
  PreviewItems: semanticPart('ol', 'study-practice-preview-items'),
  PreviewItem: semanticPart('li', 'study-practice-preview-item'),
  Explanation: semanticPart('div', 'study-practice-explanation'),
  /** The selected kind's settings card: header, optional fields, summary chips, instructions. */
  GenerationSettings: semanticPart('section', 'study-generation-settings'),
  GenerationSettingsHeader: semanticPart('div', 'study-generation-settings-header'),
  GenerationSettingsTitle: semanticPart('h3', 'study-generation-settings-title'),
  GenerationSettingsBody: semanticPart('div', 'study-generation-settings-body'),
  GenerationChips: semanticPart('ul', 'study-generation-chips'),
  GenerationChip: semanticPart('li', 'study-generation-chip'),
  PageChoices: semanticPart('div', 'study-generation-page-choices'),
  GenerationLayout: semanticPart('div', 'study-generation-layout'),
  GenerationBrief: semanticPart('div', 'study-generation-brief'),
  GenerationPages: semanticPart('div', 'study-generation-pages'),
  GenerationStatus: semanticPart('div', 'study-generation-status'),
  GenerationGroupLabel: semanticPart('span', 'study-generation-group-label'),
  GenerationKindIcon: semanticPart('span', 'study-generation-kind-icon'),
  SourcesHeading: semanticPart('div', 'study-generation-sources-heading'),
  FooterNote: semanticPart('p', 'study-generation-footer-note'),
  ExamPage,
  ExamSession: semanticPart('div', 'study-exam-session'),
  ExamBody: semanticPart('div', 'study-exam-body'),
  ExamPrompt: semanticPart('h2', 'study-exam-prompt'),
  ExamFeedback: semanticPart('p', 'study-exam-feedback'),
  ExamAnswer: semanticPart('form', 'study-exam-answer'),
  ExamResult: semanticPart('div', 'study-exam-result'),
  ExamTranscript: semanticPart('div', 'study-exam-transcript'),
  SourceInputs: semanticPart('div', 'study-practice-source-inputs'),
  Stage: semanticPart('div', 'study-practice-stage'),
  StageBody: semanticPart('div', 'study-practice-stage-body'),
  StageFooter: semanticPart('div', 'study-practice-stage-footer'),
  FooterContext: semanticPart('div', 'study-practice-footer-context'),
  ReviewList: semanticPart('ol', 'study-practice-review-list'),
  ReviewItem: semanticPart('li', 'study-practice-review-item'),
  Outline: semanticPart('section', 'study-practice-outline'),
  OutlineList: semanticPart('ol', 'study-practice-outline-list'),
  OutlineKind: semanticPart('span', 'study-practice-outline-kind'),
  RevealAction: semanticPart('div', 'study-practice-reveal-action'),
  Prompt: semanticPart('h2', 'study-practice-prompt'),
  Active: semanticPart('div', 'study-practice-active'),
  ProgressHeading: semanticPart('div', 'study-practice-progress-heading'),
  Progress: semanticPart('progress', 'study-practice-progress'),
  Flashcard: semanticPart('div', 'study-practice-flashcard'),
  CardAnswer: semanticPart('div', 'study-practice-card-answer'),
  MutedText: semanticPart('span', 'study-practice-muted'),
  RatingArea: semanticPart('div', 'study-practice-rating-area'),
  Muted: semanticPart('p', 'study-practice-muted'),
  Ratings: semanticPart('div', 'study-practice-ratings'),
  Complete: semanticPart('div', 'study-practice-complete'),
  Library: semanticPart('div', 'study-practice-library'),
  LibraryHeading: semanticPart('div', 'study-practice-library-heading'),
  Empty: semanticPart('div', 'study-practice-empty'),
  LibraryList: semanticPart('div', 'study-practice-library-list'),
  LibraryIconText: semanticPart('span', 'study-practice-library-icon'),
  LibraryLabelText: semanticPart('span', 'study-practice-library-label'),
  LibraryAgeText: semanticPart('span', 'study-practice-library-age'),
  Content: semanticPart('div', 'study-practice-content'),
  Question: semanticPart('form', 'study-practice-question'),
  Answers: semanticPart('fieldset', 'study-practice-answers'),
  ShortAnswer: semanticPart('div', 'study-practice-short-answer'),
  Choice: semanticPart('label', 'study-practice-choice'),
  ChoiceLetterText: semanticPart('span', 'study-practice-choice-letter'),
  ChoiceBody: semanticPart('span', 'study-practice-choice-body'),
  ChoiceStatus: semanticPart('span', 'study-practice-choice-status'),
  Results: semanticPart('section', 'study-practice-results'),
  ReviewHeading: semanticPart('div', 'study-practice-review-heading'),
  Feedback: semanticPart('div', 'study-practice-feedback'),
  ResultContent: semanticPart('div', 'study-practice-result-content'),
  Score: semanticPart('p', 'study-practice-score'),
  ResultList: semanticPart('div', 'study-practice-result-list'),
  Result: semanticPart('details', 'study-practice-result'),
  VerdictText: semanticPart('span', 'study-practice-verdict'),
  ResultLabelText: semanticPart('span', 'study-practice-result-label'),
  ResultBody: semanticPart('div', 'study-practice-result-body'),
  Intro: semanticPart('div', 'study-practice-intro'),
  Facts: semanticPart('ul', 'study-practice-facts'),
  SetupActions: semanticPart('div', 'study-practice-setup-actions')
};

function OutlineItems({
  items
}: {
  items: readonly { key: string; prompt: string; detail: ReactNode }[];
}) {
  return (
    <Practice.OutlineList>
      {items.map((item, index) => (
        <li key={item.key}>
          <span aria-hidden="true">{index + 1}</span>
          <p>{item.prompt}</p>
          <Practice.OutlineKind>{item.detail}</Practice.OutlineKind>
        </li>
      ))}
    </Practice.OutlineList>
  );
}

function ChoiceOption({
  text,
  number,
  selected,
  status,
  tone,
  ...input
}: Omit<ComponentProps<'input'>, 'children' | 'checked'> & {
  text: string;
  number: number;
  selected: boolean;
  status?: ReactNode;
  tone?: 'correct' | 'incorrect';
}) {
  return (
    <Practice.Choice data-selected={selected} data-tone={tone}>
      <input {...input} checked={selected} />
      <Practice.ChoiceLetterText aria-hidden="true">{number}</Practice.ChoiceLetterText>
      <Practice.ChoiceBody>
        <span>{text}</span>
        {status && tone && <Practice.ChoiceStatus>{status}</Practice.ChoiceStatus>}
      </Practice.ChoiceBody>
      {status && !tone && <Practice.MutedText>{status}</Practice.MutedText>}
      {tone === 'incorrect' ? (
        <IncorrectIcon aria-hidden="true" />
      ) : (
        (selected || tone) && <CorrectIcon aria-hidden="true" />
      )}
    </Practice.Choice>
  );
}

/** Displays a stable keyed sequence with optional keyboard-accessible movement controls. */
function Ordering({
  items,
  move,
  moveUpLabel,
  moveDownLabel,
  disabled,
  label
}: {
  items: readonly { key: string; text: string; tone?: 'correct' | 'incorrect' }[];
  move?: (index: number, direction: -1 | 1) => void;
  moveUpLabel?: string;
  moveDownLabel?: string;
  disabled?: boolean;
  label: string;
}) {
  const id = useId();

  return (
    <ol
      className="study-practice-ordering"
      aria-label={label}
      aria-live={move ? 'polite' : undefined}
    >
      {items.map((item, index) => (
        <li key={item.key} data-tone={item.tone}>
          <span className="study-practice-ordering-number" aria-hidden="true">
            {index + 1}
          </span>
          <span id={`${id}-${item.key}`}>{item.text}</span>
          {move && (
            <div className="study-practice-ordering-actions">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={moveUpLabel}
                aria-describedby={`${id}-${item.key}`}
                disabled={disabled || index === 0}
                onClick={() => move(index, -1)}
              >
                <MoveUpIcon aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={moveDownLabel}
                aria-describedby={`${id}-${item.key}`}
                disabled={disabled || index === items.length - 1}
                onClick={() => move(index, 1)}
              >
                <MoveDownIcon aria-hidden="true" />
              </Button>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

/** Presents content-sized read-only answer text with an explicit accessible label. */
function AnswerComparison({
  label,
  children,
  tone
}: {
  label: string;
  children: ReactNode;
  tone?: 'correct' | 'incorrect';
}) {
  const labelId = useId();

  return (
    <div
      className="study-practice-answer-comparison"
      data-tone={tone}
      role="group"
      aria-labelledby={labelId}
    >
      <h3 id={labelId}>{label}</h3>
      <p>{children}</p>
    </div>
  );
}

type VerdictTone = 'correct' | 'incorrect' | 'partial' | 'pending' | 'unanswered';

const verdictIcons = {
  correct: CorrectIcon,
  incorrect: IncorrectIcon,
  partial: PartiallyCorrectIcon,
  pending: AwaitingGradeIcon,
  unanswered: UnansweredIcon
};

/** Marks one reviewed question with its verdict icon; the label stays available to assistive technology. */
function ResultMark({ tone, label }: { tone: VerdictTone; label: string }) {
  const Icon = verdictIcons[tone];

  return (
    <span className="study-practice-result-mark" data-tone={tone}>
      <Icon aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Shows each question's verdict as one short bar, in question order. */
function ResultTally({ marks }: { marks: { key: string; tone: VerdictTone }[] }) {
  return (
    <span className="study-practice-result-tally" aria-hidden="true">
      {marks.map(({ key, tone }) => (
        <span key={key} data-tone={tone} />
      ))}
    </span>
  );
}

/** Pairs a semantic verdict tone with an icon and caller-supplied localized text. */
function ResultVerdict({ tone, children }: { tone: VerdictTone; children: ReactNode }) {
  const Icon = verdictIcons[tone];

  return (
    <span className="study-practice-result-verdict" data-tone={tone}>
      <Icon aria-hidden="true" />
      {children}
    </span>
  );
}
