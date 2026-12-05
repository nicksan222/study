import type { MaterialVersionDetailDto } from '@study/contracts';

export type QuizQuestionDetailDto = Extract<
  MaterialVersionDetailDto,
  { kind: 'quiz' }
>['content']['questions'][number];
