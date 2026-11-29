/** @file Composes learning application operations behind the feature boundary. */

import { defineService } from '@study/server';

import { learningPracticeOperations } from './practice.ts';
import { learningQuizOperations } from './quizzes.ts';
import { learningReviewOperations } from './reviews.ts';

export const Learning = defineService('study/Learning', function* () {
  return {
    ...(yield* learningPracticeOperations()),
    ...(yield* learningQuizOperations()),
    ...(yield* learningReviewOperations())
  };
});
