/** @file Generates flashcards from selected source evidence. */

import { Injectable } from '@nestjs/common';
import { AgentRule, Language, promptInputSchema } from '@study/contracts';
import { z } from 'zod';

import { Agent } from '../../core/ai/agent.base.ts';
import { CapturedSourcesTool } from '../../core/ai/tools/captured-sources-tool.service.ts';
import { groundedInstructions } from './quiz.agent.ts';

const side = z.string().trim().min(1);

/** Cards as the model writes them; stored card identities are assigned on publication. */
export const generatedFlashcardsSchema = z.object({
  kind: z.literal('flashcards'),
  cards: z.array(z.object({ front: side, back: side })).min(1)
});

export type FlashcardsContent = z.infer<typeof generatedFlashcardsSchema>;

/** Writes up to fifty cited flashcards. */
@Injectable()
export class FlashcardsAgent extends Agent<{ prompt: string }, FlashcardsContent> {
  readonly name = 'materials.flashcards';
  readonly tier = 'medium';
  readonly input = promptInputSchema;
  override readonly output = generatedFlashcardsSchema;
  override readonly rules = [AgentRule.Flashcards.key];
  override readonly tools = [CapturedSourcesTool];

  instructions(language: Language): string {
    return `${groundedInstructions(language)} Produce at most 50 useful flashcards.`;
  }

  prompt({ prompt }: { prompt: string }): string {
    return prompt;
  }
}
