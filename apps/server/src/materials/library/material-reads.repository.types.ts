import type { MaterialVersionDetailDto } from '../entities/material.entity.ts';

export type QuizQuestionDetailDto = Extract<
  MaterialVersionDetailDto,
  { kind: 'quiz' }
>['content']['questions'][number];
