import { z } from 'zod';

import { sourceKindSchema } from '../sniff.ts';

export const importCapabilityInputSchema = z.object({ kind: sourceKindSchema, mime: z.string() });

export type ImportCapabilityInput = z.infer<typeof importCapabilityInputSchema>;
