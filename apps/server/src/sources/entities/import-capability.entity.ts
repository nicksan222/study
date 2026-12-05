import { z } from 'zod';

import { sourceKindSchema } from '../support/sniff.shared.ts';

export const importCapabilitySchema = z.object({
  kind: sourceKindSchema,
  recognized: z.boolean(),
  status: z.enum(['supported', 'unavailable']),
  path: z.enum(['text', 'html', 'office', 'vision', 'none']),
  reason: z.enum(['local_decoder', 'provider_unverified', 'no_decoder']),
  provider: z.object({
    authentication: z.enum(['session_configured', 'signed_out', 'unavailable']),
    capability: z.literal('unverified')
  })
});

export type ImportCapability = z.infer<typeof importCapabilitySchema>;
