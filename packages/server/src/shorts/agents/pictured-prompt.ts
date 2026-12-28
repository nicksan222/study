import { z } from 'zod';

import type { AgentPart } from '#core/ai';

/** A task, with the pictures it talks about. */
export const picturedPromptSchema = z.object({
  prompt: z.string().min(1),
  pictures: z.array(z.object({ number: z.number(), data: z.string(), mediaType: z.string() }))
});

export type PicturedPrompt = z.infer<typeof picturedPromptSchema>;

/** Puts each picture after its number, so a writer can refer to what it sees. */
export function picturedParts({ prompt, pictures }: PicturedPrompt): readonly AgentPart[] {
  return [
    { type: 'text', text: prompt },
    ...pictures.flatMap(({ number, data, mediaType }): AgentPart[] => [
      { type: 'text', text: `Picture ${number}:` },
      { type: 'file', data, mediaType }
    ])
  ];
}
