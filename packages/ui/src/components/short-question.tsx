import { CompletedIcon, IncorrectIcon } from '@study/icons';
import { useState } from 'react';

type ShortQuestionCardProps = Readonly<{
  heading: string;
  question: string;
  options: readonly string[];
  /** Position of the right option, from 0. */
  answer: number;
  labels: Readonly<{ right: string; wrong: string }>;
}>;

/**
 * One tap answers it, and the right option shows at once. The options stay focusable afterwards, so
 * answering by keyboard keeps its place.
 */
export function ShortQuestionCard({
  heading,
  question,
  options,
  answer,
  labels
}: ShortQuestionCardProps) {
  const [chosen, setChosen] = useState<number>();
  const answered = chosen !== undefined;

  return (
    <div className="ui-short-question">
      <p className="ui-short-question-heading">{heading}</p>
      <h2>{question}</h2>
      <ul>
        {options.map((option, index) => (
          <li key={option}>
            <button
              type="button"
              aria-pressed={index === chosen}
              data-mark={answered ? markOf(index, chosen, answer) : undefined}
              aria-disabled={answered}
              onClick={() => setChosen(chosen ?? index)}
            >
              <span>{option}</span>
              {answered && index === answer && <CompletedIcon aria-hidden />}
              {answered && index === chosen && index !== answer && <IncorrectIcon aria-hidden />}
            </button>
          </li>
        ))}
      </ul>
      <p className="ui-short-question-outcome" aria-live="polite">
        {answered && (chosen === answer ? labels.right : labels.wrong)}
      </p>
    </div>
  );
}

function markOf(option: number, chosen: number, answer: number) {
  if (option === answer) return 'right';

  return option === chosen ? 'wrong' : undefined;
}
