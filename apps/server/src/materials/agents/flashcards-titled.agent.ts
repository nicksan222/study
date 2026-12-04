/** @file Generates flashcards together with a title derived from their evidence. */

import { Injectable } from '@nestjs/common';
import {
  AgentRule,
  Language,
  promptInputSchema,
  titledFlashcardsGenerationOutputSchema
} from '@study/contracts';
import type { z } from 'zod';

import { Agent } from '../../core/ai/agent.base.ts';
import { CapturedSourcesTool } from '../../core/ai/tools/captured-sources-tool.service.ts';
import { FlashcardsAgent } from './flashcards.agent.ts';
import { titleInstructions } from './quiz.agent.ts';

export type TitledFlashcards = z.infer<typeof titledFlashcardsGenerationOutputSchema>;

/** Writes flashcards and names them when the request asked for an automatic title. */
@Injectable()
export class FlashcardsTitledAgent extends Agent<{ prompt: string }, TitledFlashcards> {
  readonly name = 'materials.flashcards-titled';
  readonly tier = 'medium';
  readonly input = promptInputSchema;
  override readonly output = titledFlashcardsGenerationOutputSchema;
  override readonly rules = [AgentRule.Flashcards.key, AgentRule.Titles.key];
  override readonly tools = [CapturedSourcesTool];

  constructor(private readonly flashcards: FlashcardsAgent) {
    super();
  }

  instructions(language: Language): string {
    return `${this.flashcards.instructions(language)} ${titleInstructions}`;
  }

  prompt({ prompt }: { prompt: string }): string {
    return prompt;
  }
}
