import { z } from 'zod';

export const promptInputSchema = z.object({ prompt: z.string() });
