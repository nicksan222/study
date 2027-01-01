import { z } from 'zod';

/** The pages to transcribe: a PDF or an image, as base64 with its media type. */
export const visionTranscriptionInput = z.object({
  prompt: z.string().min(1),
  data: z.base64().min(1),
  mediaType: z.string().regex(/^(application\/pdf|image\/[a-z0-9.+-]+)$/)
});

export type VisionTranscriptionInput = z.infer<typeof visionTranscriptionInput>;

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
