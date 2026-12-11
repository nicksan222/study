/** @file Generates a quiz together with a title derived from its evidence. */

import { Injectable } from '@nestjs/common';
import { AgentRule, Language } from '@study/server/api';
import type { z } from 'zod';

import { Agent, CapturedSourcesTool } from '#core/ai';

import { promptInputSchema } from '../../api/ai/shared.ts';
import { titledQuizGenerationOutputSchema } from '../entities/material-generation.entity.ts';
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
