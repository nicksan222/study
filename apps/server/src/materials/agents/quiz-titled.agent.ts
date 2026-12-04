/** @file Generates a quiz together with a title derived from its evidence. */

import { Injectable } from '@nestjs/common';
import {
  AgentRule,
  Language,
  promptInputSchema,
  titledQuizGenerationOutputSchema
} from '@study/contracts';
import type { z } from 'zod';

import { Agent } from '../../core/ai/agent.base.ts';
import { CapturedSourcesTool } from '../../core/ai/tools/captured-sources-tool.service.ts';
import { QuizAgent, titleInstructions } from './quiz.agent.ts';

export type TitledQuiz = z.infer<typeof titledQuizGenerationOutputSchema>;

/** Writes a quiz and names it when the request asked for an automatic title. */
@Injectable()
export class QuizTitledAgent extends Agent<{ prompt: string }, TitledQuiz> {
  readonly name = 'materials.quiz-titled';
  readonly tier = 'medium';
  readonly input = promptInputSchema;
  override readonly output = titledQuizGenerationOutputSchema;
  override readonly rules = [AgentRule.Quizzes.key, AgentRule.Titles.key];
  override readonly tools = [CapturedSourcesTool];

  constructor(private readonly quiz: QuizAgent) {
    super();
  }

  instructions(language: Language): string {
    return `${this.quiz.instructions(language)} ${titleInstructions}`;
  }

  prompt({ prompt }: { prompt: string }): string {
    return prompt;
  }
}
