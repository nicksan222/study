/** @file Validates generated question specifications against supported question kinds and required fields. */

import type { z } from 'zod';

import type { materialGenerationInputSchema } from '../dto/request-material-generation.dto.ts';
import type { materialGenerationPublicationSchema } from '../entities/material-generation.entity.ts';
import * as featureErrors from '../errors.ts';

type GenerationInput = z.output<typeof materialGenerationInputSchema>;

type GeneratedContent = z.output<typeof materialGenerationPublicationSchema>['content'];

/** The question shape a generation request asked for, checked against what the model wrote. */
export class QuizRequestCheck {
  constructor(
    private readonly request: Partial<Pick<GenerationInput, 'questionSpec' | 'quizConfig'>>
  ) {}

  /** Rejects generated content that violates the captured question specification or quiz configuration. */
  accept(content: GeneratedContent): void {
    this.questionSpec(content);
    this.quizConfig(content);
  }

  private questionSpec(content: GeneratedContent) {
    const spec = this.request.questionSpec;

    if (!spec) return;

    if (
      content.kind !== 'quiz' ||
      content.questions.length !== spec.count ||
      (spec.kind === 'open'
        ? content.questions[0]?.kind !== 'open'
        : !['single_choice', 'multiple_choice'].includes(content.questions[0]?.kind ?? ''))
    )
      throw featureErrors.invalidInput('Generated quiz does not match question specification');
  }

  /** Rejects generated quizzes that violate the requested count or kind; option counts apply only to choice questions. */
  private quizConfig(content: GeneratedContent) {
    const config = this.request.quizConfig;

    if (!config) return;

    if (
      content.kind !== 'quiz' ||
      content.questions.length !== config.questionCount ||
      content.questions.some(
        (question) =>
          (config.questionKind !== 'mixed' &&
            (config.questionKind === 'choice'
              ? question.kind !== 'single_choice' && question.kind !== 'multiple_choice'
              : question.kind !== config.questionKind)) ||
          ('choices' in question && question.choices.length !== config.choiceCount)
      )
    )
      throw featureErrors.invalidInput('Generated quiz does not match quiz configuration');
  }
}
