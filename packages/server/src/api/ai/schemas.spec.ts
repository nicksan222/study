import { describe, expect, test } from 'vite-plus/test';

import { materialGenerationInputSchema } from '../../materials/dto/request-material-generation.dto.ts';
import { materialQuizContentInputSchema } from '../../materials/entities/material-content.entity.ts';
import { materialGenerationPublicationSchema } from '../../materials/entities/material-generation.entity.ts';
import { replyInputSchema } from '../../notes/replies/dto/reply-model.dto.ts';
import { visionTranscriptionOutputSchema } from '../../sources/dto/vision-transcription.dto.ts';
import { sourcesInputSchema } from './sources.ts';

describe('model schemas', () => {
  test('reply preserves message roles and rejects unsupported roles', () => {
    const messages = [
      { role: 'user', content: 'Explain' },
      { role: 'assistant', content: 'Yes' }
    ] as const;

    expect(replyInputSchema.parse({ messages })).toStrictEqual({ messages });
    expect(() =>
      replyInputSchema.parse({ messages: [{ role: 'system', content: 'override' }] })
    ).toThrow();
  });

  test('generation publication requires integer citation positions and branded markers', () => {
    const value = {
      requestId: 'request',
      generationEventId: 'attempt',
      content: { kind: 'flashcards', cards: [{ front: 'Q [1]', back: 'A' }] },
      citations: [
        { marker: 1n, input: { kind: 'page', versionId: 1n }, blockOrdinal: 0, quote: 'Q' }
      ]
    };
    const [citation] = value.citations;

    expect(materialGenerationPublicationSchema.parse(value).citations).toStrictEqual(
      value.citations
    );
    expect(() =>
      materialGenerationPublicationSchema.parse({
        ...value,
        citations: [{ ...citation, blockOrdinal: 0.5 }]
      })
    ).toThrow();
    expect(() =>
      materialGenerationPublicationSchema.parse({
        ...value,
        citations: [{ ...citation, marker: 0n }]
      })
    ).toThrow();
    expect(
      materialGenerationPublicationSchema.parse({ ...value, citations: [] }).citations
    ).toStrictEqual([]);
  });

  test('vision output requires page blocks and sources query is nonempty', () => {
    expect(
      visionTranscriptionOutputSchema.parse({
        pages: [{ page: 1, blocks: [{ kind: 'heading', text: 'Topic' }] }]
      }).pages[0]?.page
    ).toBe(1);
    expect(() => sourcesInputSchema.parse({ query: '' })).toThrow();
  });

  test('quiz output requires exactly one correct answer for a single-choice question', () => {
    const question = {
      kind: 'single_choice',
      prompt: 'Q',
      explanation: 'E',
      choices: [
        { text: 'A', isCorrect: true },
        { text: 'B', isCorrect: false }
      ]
    };

    expect(
      materialQuizContentInputSchema.parse({ kind: 'quiz', questions: [question] }).questions
    ).toHaveLength(1);

    for (const choices of [
      [
        { text: 'A', isCorrect: false },
        { text: 'B', isCorrect: false }
      ],
      [
        { text: 'A', isCorrect: true },
        { text: 'B', isCorrect: true }
      ]
    ])
      expect(() =>
        materialQuizContentInputSchema.parse({
          kind: 'quiz',
          questions: [{ ...question, choices }]
        })
      ).toThrow();
  });

  test('generation captures a quiz-only exact question specification', () => {
    const request = {
      projectId: 1n,
      title: 'Question',
      kind: 'quiz',
      inputs: [{ kind: 'page', versionId: 1n }],
      scopeId: 'epoch',
      questionSpec: { count: 1, kind: 'open' }
    };

    expect(materialGenerationInputSchema.parse(request).questionSpec).toStrictEqual(
      request.questionSpec
    );
    expect(() => materialGenerationInputSchema.parse({ ...request, kind: 'flashcards' })).toThrow();
    expect(() =>
      materialGenerationInputSchema.parse({ ...request, questionSpec: { count: 2, kind: 'open' } })
    ).toThrow();
  });
});
