import { z } from 'zod';

import { ConvertTextValidation } from './convert-text.validation.ts';

export const conversionStrategiesInputSchema = z.object({});

export const textConversionInputSchema = z.object({
  text: z.string().min(1).max(100000).refine(ConvertTextValidation.hasVisibleText)
});

export type TextConversionInput = z.infer<typeof textConversionInputSchema>;
