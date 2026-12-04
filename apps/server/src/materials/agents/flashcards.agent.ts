/** @file Generates flashcards from selected source evidence. */

import { Injectable } from '@nestjs/common';
import {
  AgentRule,
  Language,
  materialFlashcardsContentInputSchema,
  promptInputSchema
} from '@study/contracts';
import type { z } from 'zod';

import { Agent } from '../../core/ai/agent.base.ts';
import { CapturedSourcesTool } from '../../core/ai/tools/captured-sources-tool.service.ts';
import { groundedInstructions } from './quiz.agent.ts';

export type FlashcardsContent = z.infer<typeof materialFlashcardsContentInputSchema>;

/** Writes up to fifty cited flashcards. */
@Injectable()
export class FlashcardsAgent extends Agent<{ prompt: string }, FlashcardsContent> {
  readonly name = 'materials.flashcards';
  readonly tier = 'medium';
  readonly input = promptInputSchema;
  override readonly output = materialFlashcardsContentInputSchema;
  override readonly rules = [AgentRule.Flashcards.key];
  override readonly tools = [CapturedSourcesTool];

  instructions(language: Language): string {
    return `${groundedInstructions(language)} Produce at most 50 useful flashcards.`;
  }

  prompt({ prompt }: { prompt: string }): string {
    return prompt;
  }
}
