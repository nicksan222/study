import { z } from 'zod';

import { pageIdSchema, pageVersionIdSchema } from '../../api/ids.ts';

export const retirementPreviewSchema = z.object({
  pageId: pageIdSchema,
  token: z.string(),
  versionIds: z.array(pageVersionIdSchema),
  blockedVersionIds: z.array(pageVersionIdSchema),
  semantics: z.literal('retire_bodies_retain_identities')
});

export type RetirementPreview = z.infer<typeof retirementPreviewSchema>;
