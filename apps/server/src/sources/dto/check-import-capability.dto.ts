import { z } from 'zod';

import { sourceKindSchema } from '../support/sniff.shared.ts';

export const importCapabilityInputSchema = z.object({ kind: sourceKindSchema, mime: z.string() });

export type ImportCapabilityInput = z.infer<typeof importCapabilityInputSchema>;
