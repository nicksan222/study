import { z } from 'zod';

export const sourcesInputSchema = z.object({ query: z.string().min(1) });

export const sourceEvidenceSchema = z.object({
  id: z.string(),
  name: z.string(),
  text: z.string()
});

export const sourcesOutputSchema = z.array(sourceEvidenceSchema);
