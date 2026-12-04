import { z } from 'zod';

export const visionTranscriptionInputSchema = z.object({
  prompt: z.string(),
  data: z.instanceof(Uint8Array),
  mediaType: z.string()
});

export const visionTranscriptionOutputSchema = z.object({
  pages: z.array(
    z.object({
      page: z.int(),
      blocks: z.array(
        z.object({
          kind: z.enum(['paragraph', 'heading', 'list_item', 'table', 'code']),
          text: z.string()
        })
      )
    })
  )
});
