/** Interactive written examinations use exact content inputs and a bounded transcript. */
import { z } from 'zod';

import { WrittenExamValidation } from './written-exam.validation.ts';

export const writtenExamAnswerLimit = 4000;

export const writtenExamTopicLimit = 240;

export const writtenExamTurnLimit = 10;

const writtenText = (max: number) => z.string().max(max).refine(WrittenExamValidation.notBlank);

const concept = writtenText(writtenExamTopicLimit);

const question = writtenText(800);

const reply = writtenText(600);

const hint = writtenText(600);

const promptShape = { question, reply: reply.optional(), hint: hint.optional() };

const answer = writtenText(writtenExamAnswerLimit);

const exchange = z.object({ ...promptShape, answer });

export const writtenExamStepSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('start'), topic: concept.optional() }),
  z.object({
    kind: z.literal('answer'),
    concept,
    history: z.array(exchange).min(1).max(writtenExamTurnLimit)
  }),
  z.object({
    kind: z.literal('finish'),
    concept,
    history: z.array(exchange).max(writtenExamTurnLimit)
  }),
  z.object({
    kind: z.literal('hint'),
    concept,
    history: z.array(exchange).max(writtenExamTurnLimit - 1),
    current: z.object(promptShape),
    draft: answer.optional()
  })
]);

export const writtenExamResultSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('opening'), concept, question }),
  z.object({ kind: z.literal('question'), question, reply }),
  z.object({ kind: z.literal('hint'), message: hint }),
  z.object({ kind: z.literal('summary'), understood: z.boolean(), feedback: writtenText(3000) }),
  z.object({ kind: z.literal('unavailable') })
]);

export type WrittenExamResult = z.infer<typeof writtenExamResultSchema>;

export const writtenExamAgentInputSchema = z.object({
  step: writtenExamStepSchema,
  evidence: z.array(z.object({ name: z.string(), preview: z.string() }))
});

export const writtenExamAgentOutputSchema = z.object({ next: writtenExamResultSchema });
