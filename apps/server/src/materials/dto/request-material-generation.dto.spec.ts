import { describe, expect, test } from 'vite-plus/test';

import {
  titledFlashcardsGenerationOutputSchema,
  titledQuizGenerationOutputSchema
} from '../entities/material-generation.entity.ts';
import { materialGenerationInputSchema } from './request-material-generation.dto.ts';

const rejects = (value: unknown) =>
  expect(materialGenerationInputSchema.safeParse(value).success).toBe(false);

describe('materialGenerationInputSchema', () => {
  test('quiz generation settings are bounded, quiz-only and separate from slot specifications', () => {
    const quizConfig = {
      questionCount: 5,
      choiceCount: 4,
      questionKind: 'mixed',
      difficulty: 'balanced'
    };
    const request = {
      projectId: 1n,
      title: 'Quiz',
      kind: 'quiz',
      inputs: [{ kind: 'page', versionId: 1n }],
      quizConfig
    };

    expect(materialGenerationInputSchema.parse(request).quizConfig).toStrictEqual(quizConfig);

    for (const change of [
      { questionCount: 0 },
      { questionCount: 11 },
      { questionCount: 1.5 },
      { choiceCount: 1 },
      { choiceCount: 7 },
      { choiceCount: 2.5 },
      { questionKind: 'unknown' },
      { difficulty: 'unknown' }
    ])
      rejects({ ...request, quizConfig: { ...quizConfig, ...change } });

    rejects({ ...request, kind: 'flashcards' });
    rejects({ ...request, questionSpec: { count: 1, kind: 'open' } });
  });

  test('automatic titles retain explicit request titles and require bounded generated output titles', () => {
    const request = {
      projectId: 1n,
      title: 'New quiz',
      autoTitle: true,
      kind: 'quiz',
      inputs: [{ kind: 'page', versionId: 1n }]
    };

    expect(materialGenerationInputSchema.parse(request).autoTitle).toBe(true);
    rejects({ ...request, title: undefined });
    rejects({ ...request, autoTitle: 1 });

    for (const [schema, content] of [
      [
        titledQuizGenerationOutputSchema,
        {
          kind: 'quiz',
          questions: [{ kind: 'open', prompt: 'Q', explanation: 'E', referenceAnswer: 'A' }]
        }
      ],
      [
        titledFlashcardsGenerationOutputSchema,
        { kind: 'flashcards', cards: [{ front: 'Q', back: 'A' }] }
      ]
    ] as const) {
      expect(schema.parse({ title: 'Cellular respiration', content }).title).toBe(
        'Cellular respiration'
      );

      for (const title of [undefined, '', ' ', 'x'.repeat(201)])
        expect(schema.safeParse({ title, content }).success).toBe(false);
    }
  });

  test('requests require a project and distinct inputs', () => {
    const request = {
      projectId: 1n,
      title: 'Cards',
      kind: 'flashcards',
      inputs: [{ kind: 'page', versionId: 1n }]
    };

    expect(materialGenerationInputSchema.parse(request).kind).toBe('flashcards');
    rejects({ ...request, projectId: undefined });
    rejects({ ...request, inputs: [] });
    rejects({ ...request, inputs: [...request.inputs, ...request.inputs] });
  });
});
