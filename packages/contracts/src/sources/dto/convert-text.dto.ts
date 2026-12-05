import { z } from 'zod';

export const conversionStrategiesInputSchema = z.object({});

export const textConversionInputSchema = z.object({
  text: z
    .string()
    .min(1)
    .max(100000)
    .refine((text) => text.trim().length > 0)
});

export type TextConversionInput = z.infer<typeof textConversionInputSchema>;
