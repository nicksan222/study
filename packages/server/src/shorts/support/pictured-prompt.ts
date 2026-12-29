import { z } from 'zod';

/** A task, with the pictures it talks about. */
export const picturedPromptSchema = z.object({
  prompt: z.string().min(1),
  pictures: z.array(z.object({ number: z.number(), data: z.string(), mediaType: z.string() }))
});

export type PicturedPrompt = z.infer<typeof picturedPromptSchema>;
