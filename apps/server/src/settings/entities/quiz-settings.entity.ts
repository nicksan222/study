import { z } from 'zod';

const difficultySchema = z.enum(['easy', 'balanced', 'challenging']);

/** Generation defaults for each specialized practice mode. */
const practiceGenerationSettingsSchema = z.object({
  questionCount: z.int().min(1).max(10),
  difficulty: difficultySchema
});

export const quizSettingsSchema = z.object({
  feedbackTiming: z.enum(['end', 'immediate']).default('end'),
  practice: z
    .object({
      fill_blank: practiceGenerationSettingsSchema.optional(),
      ordering: practiceGenerationSettingsSchema.optional(),
      matching: practiceGenerationSettingsSchema.optional(),
      true_false: practiceGenerationSettingsSchema.optional()
    })
    .optional(),
  questionCount: z.int().min(1).max(10),
  questionOrder: z.enum(['source', 'shuffle']),
  shuffleChoices: z.boolean(),
  questionKind: z.enum([
    'all',
    'choice',
    'open',
    'fill_blank',
    'ordering',
    'matching',
    'true_false'
  ]),
  choiceCount: z.int().min(2).max(6).default(4),
  difficulty: difficultySchema.default('balanced')
});

export type QuizSettings = z.infer<typeof quizSettingsSchema>;

export type SpecializedPracticeKind = keyof NonNullable<QuizSettings['practice']>;

export const defaultQuizSettings: QuizSettings = {
  feedbackTiming: 'end',
  questionCount: 10,
  questionOrder: 'source',
  shuffleChoices: true,
  questionKind: 'all',
  choiceCount: 4,
  difficulty: 'balanced'
};

/** Unsaved modes inherit the general generation defaults until customized. */
export function practiceGenerationSettings(settings: QuizSettings, kind: SpecializedPracticeKind) {
  return (
    settings.practice?.[kind] ?? {
      questionCount: settings.questionCount,
      difficulty: settings.difficulty
    }
  );
}
