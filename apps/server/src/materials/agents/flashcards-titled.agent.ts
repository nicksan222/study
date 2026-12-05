/** @file Generates flashcards together with a title derived from their evidence. */

import { Injectable } from '@nestjs/common';
import { AgentRule, Language } from '@study/server/api';
import { z } from 'zod';

import { Agent, CapturedSourcesTool } from '#core/ai';

import { promptInputSchema } from '../../api/ai/shared.ts';
import { materialTitleSchema } from '../entities/material-content.entity.ts';
import { FlashcardsAgent, generatedFlashcardsSchema } from './flashcards.agent.ts';
import { titleInstructions } from './quiz.agent.ts';

const titledFlashcardsSchema = z.object({
  title: materialTitleSchema,
  content: generatedFlashcardsSchema
});

export type TitledFlashcards = z.infer<typeof titledFlashcardsSchema>;

/** Writes flashcards and names them when the request asked for an automatic title. */
@Injectable()
export class FlashcardsTitledAgent extends Agent<{ prompt: string }, TitledFlashcards> {
  readonly name = 'materials.flashcards-titled';
  readonly tier = 'medium';
  readonly input = promptInputSchema;
  override readonly output = titledFlashcardsSchema;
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
