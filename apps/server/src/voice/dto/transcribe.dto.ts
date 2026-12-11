import { z } from 'zod';

export const MAX_DICTATION_SAMPLES = 480_000;

/** Bounded local dictation input; all samples are 16 kHz mono signed PCM16. */
export const dictationInputSchema = z.object({
  samples: z.array(z.int().min(-32768).max(32767)).min(1).max(MAX_DICTATION_SAMPLES)
});

export type DictationInput = z.infer<typeof dictationInputSchema>;
