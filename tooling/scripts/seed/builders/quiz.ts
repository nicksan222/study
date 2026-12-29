import type { MaterialQuestionInput } from '@study/server/api';

type Question = MaterialQuestionInput;

export function choice(
  prompt: string,
  correct: string,
  wrong: string | readonly string[],
  explanation: string
): Question {
  return {
    kind: 'single_choice',
    prompt,
    explanation,
    choices: [
      { text: correct, isCorrect: true },
      ...[wrong].flat().map((text) => ({ text, isCorrect: false }))
    ]
  };
}

export function multipleChoice(
  prompt: string,
  correct: readonly string[],
  wrong: readonly string[],
  explanation: string
): Question {
  return {
    kind: 'multiple_choice',
    prompt,
    explanation,
    choices: [
      ...correct.map((text) => ({ text, isCorrect: true })),
      ...wrong.map((text) => ({ text, isCorrect: false }))
    ]
  };
}

export function openQuestion(
  prompt: string,
  referenceAnswer: string,
  explanation: string
): Question {
  return { kind: 'open', prompt, referenceAnswer, explanation };
}

/** The prompt marks its single blank with four underscores. */
export function fillBlank(prompt: string, referenceAnswer: string, explanation: string): Question {
  return { kind: 'fill_blank', prompt, referenceAnswer, explanation };
}

export function trueFalse(prompt: string, isTrue: boolean, explanation: string): Question {
  return { kind: 'true_false', prompt, isTrue, explanation };
}

/** Items are given in their correct order. */
export function ordering(prompt: string, items: readonly string[], explanation: string): Question {
  return { kind: 'ordering', prompt, items: items.map((text) => ({ text })), explanation };
}

export function matching(
  prompt: string,
  pairs: readonly (readonly [term: string, definition: string])[],
  explanation: string
): Question {
  return {
    kind: 'matching',
    prompt,
    pairs: pairs.map(([term, definition]) => ({ term, definition })),
    explanation
  };
}
