import { z } from 'zod';

import {
  matchingDefinitionIdSchema,
  matchingTermIdSchema,
  quizChoiceIdSchema,
  quizOrderingItemIdSchema
} from '../../ids.ts';

export const orderingAnswerSchema = z.object({
  type: z.literal('ordering'),
  itemIds: z
    .array(quizOrderingItemIdSchema)
    .min(2)
    .max(10)
    .refine((ids) => new Set(ids).size === ids.length)
});

export type OrderingAnswer = z.infer<typeof orderingAnswerSchema>;

/** Stored JSON form of an ordering answer; item ids are written as decimal strings. */
export const orderingAnswerJsonSchema = z.codec(z.string(), orderingAnswerSchema, {
  decode: (text, context) => {
    try {
      const value = JSON.parse(text) as { readonly itemIds?: unknown } | null;
      const itemIds = Array.isArray(value?.itemIds)
        ? value.itemIds.map((id: unknown) => (typeof id === 'string' ? BigInt(id) : id))
        : value?.itemIds;

      return { ...value, itemIds } as z.input<typeof orderingAnswerSchema>;
    } catch {
      context.issues.push({ code: 'custom', message: 'Invalid ordering answer', input: text });

      return z.NEVER;
    }
  },
  encode: (answer) =>
    JSON.stringify({ type: answer.type, itemIds: answer.itemIds.map((id) => id.toString()) })
});

export const matchingAssociationsSchema = z
  .array(z.object({ termId: matchingTermIdSchema, definitionId: matchingDefinitionIdSchema }))
  .min(2)
  .max(8)
  .refine(
    (associations) =>
      new Set(associations.map((association) => association.termId)).size ===
        associations.length &&
      new Set(associations.map((association) => association.definitionId)).size ===
        associations.length
  );

export type MatchingAssociations = z.infer<typeof matchingAssociationsSchema>;

export const matchingAnswerSchema = z.object({
  type: z.literal('matching'),
  associations: matchingAssociationsSchema
});

export const quizAnswerSchema = z.union([
  matchingAnswerSchema,
  orderingAnswerSchema,
  z.object({ type: z.literal('open'), answer: z.string().trim().min(1).max(100000) }),
  z.object({ type: z.literal('choice'), choiceIds: z.array(quizChoiceIdSchema).min(1).max(100) })
]);

export type QuizAnswer = z.infer<typeof quizAnswerSchema>;
