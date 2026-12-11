import { z } from 'zod';

export const transcriptionSchema = z.object({ text: z.string() });

export type Transcription = z.infer<typeof transcriptionSchema>;
