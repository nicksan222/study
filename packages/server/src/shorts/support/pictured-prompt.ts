import { z } from 'zod';

/** A task, with the pictures it talks about. Browser tests read this file, so it leaves out the AI module. */
export const picturedPromptSchema = z.object({
  prompt: z.string().min(1),
  pictures: z.array(z.object({ number: z.number(), data: z.string(), mediaType: z.string() }))
});

export type PicturedPrompt = z.infer<typeof picturedPromptSchema>;
