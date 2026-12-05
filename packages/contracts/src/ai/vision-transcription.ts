import { z } from 'zod';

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
