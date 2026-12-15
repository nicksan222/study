import { z } from 'zod';

import { pageVersionIdSchema, projectIdSchema } from '../../api/ids.ts';
import { contentInputSchema } from '../../api/inputs.ts';
import { keySchema, pageTitleSchema } from '../entities/page.entity.ts';
import { TransformPageValidation } from './transform-page.validation.ts';

const transformOperationsSchema = z
  .array(
    z.enum([
      'clarity',
      'grammar',
      'structure',
      'combine',
      'deduplicate',
      'summarize',
      'explain',
      'expand',
      'translate',
      'factual_correction'
    ])
  )
  .min(1)
  .max(10)
  .refine(TransformPageValidation.distinctValues);

export const transformRequestSchema = z.object({
  contextRequestId: z.string().min(1),
  title: pageTitleSchema,
  operations: transformOperationsSchema,
  editTargetVersionId: pageVersionIdSchema.optional()
});

export const transformKeySchema = z.object({ requestId: z.string() });

export const retryTransformSchema = transformKeySchema.extend({ retryId: keySchema });

const outputLanguageSchema = z.enum(['english', 'italian']);

export const mergeRequestSchema = z.object({
  key: z.string().min(1).max(100),
  title: pageTitleSchema,
  versions: z
    .array(pageVersionIdSchema)
    .min(2)
    .max(20)
    .refine(TransformPageValidation.distinctValues),
  instruction: z.string().max(10000),
  language: outputLanguageSchema,
  projectId: projectIdSchema.optional()
});

export const studyNotesInstructionLimit = 10000;

export const studyNotesRequestSchema = z.object({
  key: z.uuid(),
  title: pageTitleSchema,
  projectId: projectIdSchema,
  inputs: z.array(contentInputSchema).min(1).max(20).refine(TransformPageValidation.distinctInputs),
  instruction: z.string().max(studyNotesInstructionLimit),
  language: outputLanguageSchema
});

export type TransformRequest = z.infer<typeof transformRequestSchema>;

export type TransformKey = z.infer<typeof transformKeySchema>;

export type RetryTransformInput = z.infer<typeof retryTransformSchema>;

export type MergeRequest = z.infer<typeof mergeRequestSchema>;

export type StudyNotesRequest = z.infer<typeof studyNotesRequestSchema>;
