import { z } from 'zod';

import { pageVersionIdSchema } from '../../api/ids.ts';
import { keySchema, pageTitleSchema } from '../entities/page.entity.ts';

export const proposalKeySchema = z.object({ requestId: keySchema });

export const applyProposalSchema = proposalKeySchema.extend({
  key: keySchema,
  expectedVersionId: pageVersionIdSchema
});

export const keepProposalSchema = proposalKeySchema.extend({
  key: keySchema,
  title: pageTitleSchema
});

export type ProposalKey = z.infer<typeof proposalKeySchema>;

export type ApplyProposalInput = z.infer<typeof applyProposalSchema>;

export type KeepProposalInput = z.infer<typeof keepProposalSchema>;
