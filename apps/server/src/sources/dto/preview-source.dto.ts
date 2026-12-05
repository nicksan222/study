import type { z } from 'zod';

import { sourceIdInputSchema } from './source-inputs.dto.ts';

export const sourcePreviewInputSchema = sourceIdInputSchema;

export type SourcePreviewInput = z.infer<typeof sourcePreviewInputSchema>;
