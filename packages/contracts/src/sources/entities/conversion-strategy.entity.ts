import { z } from 'zod';

export const conversionStrategyIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

export const conversionStrategySchema = z.object({
  id: conversionStrategyIdSchema,
  name: z.string(),
  supportedInputs: z.array(z.enum(['text', 'pdf']))
});

export type ConversionStrategy = z.infer<typeof conversionStrategySchema>;

export const textConversionOutputSchema = z.string().min(1).max(100000);
