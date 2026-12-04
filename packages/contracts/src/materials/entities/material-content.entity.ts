/** Authored quiz and flashcard bodies accepted when a material version is written. */
import { z } from 'zod';

import { materialCardIdSchema } from '../../ids.ts';

const nonempty = z.string().trim().min(1);

export const materialTitleSchema = z.string().trim().min(1).max(200);

const quizChoiceInputSchema = z.object({ text: nonempty, isCorrect: z.boolean() });

const choiceQuestionShape = {
  prompt: nonempty,
  explanation: nonempty,
  choices: z.array(quizChoiceInputSchema).min(2).max(100)
};

const normalizeMatchingText = (value: string) => value.trim().normalize('NFKC').toLowerCase();

const distinctBy = <T>(values: readonly T[], key: (value: T) => unknown) =>
  new Set(values.map(key)).size === values.length;

export const materialQuestionInputSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ordering'),
    prompt: nonempty,
    explanation: nonempty,
    items: z
      .array(z.object({ text: nonempty }))
      .min(2)
      .max(10)
      .refine((items) => distinctBy(items, (item) => item.text))
  }),
  z
    .object({
      kind: z.literal('matching'),
      prompt: nonempty,
      explanation: nonempty,
      pairs: z
        .array(z.object({ term: nonempty, definition: nonempty }))
        .min(2)
        .max(8)
    })
    .refine(
      ({ pairs }) =>
        distinctBy(pairs, (pair) => normalizeMatchingText(pair.term)) &&
        distinctBy(pairs, (pair) => normalizeMatchingText(pair.definition))
    ),
  z.object({
    kind: z.literal('true_false'),
    prompt: nonempty,
    explanation: nonempty,
    isTrue: z.boolean()
  }),
  z
    .object({ kind: z.literal('single_choice'), ...choiceQuestionShape })
    .refine((question) => question.choices.filter((choice) => choice.isCorrect).length === 1),
  z
    .object({ kind: z.literal('multiple_choice'), ...choiceQuestionShape })
    .refine((question) => question.choices.some((choice) => choice.isCorrect)),
  z.object({
    kind: z.literal('open'),
    prompt: nonempty,
    explanation: nonempty,
    referenceAnswer: nonempty
  }),
  z.object({
    kind: z.literal('fill_blank'),
    prompt: nonempty.refine((prompt) => {
      const blanks = prompt.match(/_{4,}/g);

      return blanks?.length === 1 && blanks[0] === '____';
    }),
    explanation: nonempty,
    referenceAnswer: nonempty
  })
]);

export type MaterialQuestionInput = z.infer<typeof materialQuestionInputSchema>;

/** Narrows model-graded text questions without treating other objective kinds as choices. */
export function isTextQuestionKind(
  kind: MaterialQuestionInput['kind']
): kind is 'open' | 'fill_blank' {
  return kind === 'open' || kind === 'fill_blank';
}

export const materialQuizContentInputSchema = z.object({
  kind: z.literal('quiz'),
  questions: z.array(materialQuestionInputSchema).min(1)
});

export const materialFlashcardsContentInputSchema = z
  .object({
    kind: z.literal('flashcards'),
    cards: z
      .array(
        z.object({ cardId: materialCardIdSchema.optional(), front: nonempty, back: nonempty })
      )
      .min(1)
  })
  .refine((content) => {
    const ids = content.cards.flatMap((card) => (card.cardId === undefined ? [] : [card.cardId]));

    return new Set(ids).size === ids.length;
  });

export const materialContentInputSchema = z.discriminatedUnion('kind', [
  materialQuizContentInputSchema,
  materialFlashcardsContentInputSchema
]);

export type MaterialContentInput = z.infer<typeof materialContentInputSchema>;
