/** @file Agent definitions as scripted model expectations name them, without application code. */
import {
  materialFlashcardsContentInputSchema,
  materialGenerationPlanInputSchema,
  materialGenerationPlanSchema,
  materialNoveltyReviewInputSchema,
  materialNoveltyReviewSchema,
  materialStudyNotesSchema,
  pageTransformOutputSchema,
  promptInputSchema,
  questionClassificationSchema,
  questionInputSchema,
  titleInputSchema,
  titledQuizGenerationOutputSchema,
  writtenExamAgentInputSchema,
  writtenExamAgentOutputSchema
} from '@study/server/api';
import type { MaterialGenerationHistory, MaterialGenerationPlan } from '@study/server/api';

import { rewriteAgentInputSchema } from '../../../src/notes/dto/reply-inputs.dto.ts';
import { picturedPromptSchema } from '../../../src/shorts/support/pictured-prompt.ts';
import {
  shortsPlanSchema,
  writtenScriptSchema
} from '../../../src/shorts/support/short-writing.ts';
import { textConversionInputSchema } from '../../../src/sources/dto/convert-text.dto.ts';
import {
  visionTranscriptionInput,
  visionTranscriptionOutputSchema
} from '../../../src/sources/dto/vision-transcription.dto.ts';

export {
  duplicateMaterialItems,
  materialGenerationPrompt,
  materialNoveltyItems,
  materialRepairFeedback
} from '../../../src/materials/decoders/generation-novelty.decoder.ts';

export { planTask, scriptTask } from '../../../src/shorts/support/writing-tasks.ts';

/** Each agent by its id and the schemas its calls cross the provider boundary with. */
export const agents = {
  flashcards: {
    id: 'materials.flashcards',
    input: promptInputSchema,
    output: materialFlashcardsContentInputSchema
  },
  quiz: {
    id: 'materials.quiz-titled',
    input: promptInputSchema,
    output: titledQuizGenerationOutputSchema
  },
  studyNotes: {
    id: 'materials.study-notes',
    input: promptInputSchema,
    output: materialStudyNotesSchema
  },
  writtenExam: {
    id: 'materials.written-exam',
    input: writtenExamAgentInputSchema,
    output: writtenExamAgentOutputSchema
  },
  generationPlan: {
    id: 'materials.generation-plan',
    input: materialGenerationPlanInputSchema,
    output: materialGenerationPlanSchema
  },
  noveltyReview: {
    id: 'materials.novelty-review',
    input: materialNoveltyReviewInputSchema,
    output: materialNoveltyReviewSchema
  },
  shortsPlan: { id: 'shorts.plan', input: picturedPromptSchema, output: shortsPlanSchema },
  shortScript: { id: 'shorts.script', input: picturedPromptSchema, output: writtenScriptSchema },
  question: {
    id: 'notes.question',
    input: questionInputSchema,
    output: questionClassificationSchema
  },
  title: { id: 'notes.title', input: titleInputSchema },
  sectionTitle: { id: 'notes.section-title', input: titleInputSchema },
  rewrite: { id: 'notes.rewrite', input: rewriteAgentInputSchema },
  textConversion: { id: 'sources.text-conversion', input: textConversionInputSchema },
  visionTranscription: {
    id: 'sources.vision-transcription',
    input: visionTranscriptionInput,
    output: visionTranscriptionOutputSchema
  },
  pageTransform: {
    id: 'pages.page-transform',
    input: promptInputSchema,
    output: pageTransformOutputSchema
  }
} as const;

/** The coverage plan scripted generations answer with. */
export const generationTestPlan: MaterialGenerationPlan = {
  focus: ['Explore fresh supported learning concepts']
};

export const emptyGenerationHistory: MaterialGenerationHistory = { items: [], limited: false };
