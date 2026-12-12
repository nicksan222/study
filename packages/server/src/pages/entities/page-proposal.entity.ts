import { z } from 'zod';

import { pageIdSchema, pageVersionIdSchema } from '../../api/ids.ts';
import { proposalKeySchema } from '../dto/apply-proposal.dto.ts';

export const proposalSchema = proposalKeySchema.extend({
  pageId: pageIdSchema,
  baseVersionId: pageVersionIdSchema,
  proposedVersionId: pageVersionIdSchema,
  currentVersionId: pageVersionIdSchema
});

export type PageProposal = z.infer<typeof proposalSchema>;

export const proposalOutcomeSchema = proposalKeySchema.extend({
  outcome: z.enum(['applied', 'kept', 'conflict']),
  baseVersionId: pageVersionIdSchema,
  proposedVersionId: pageVersionIdSchema,
  currentVersionId: pageVersionIdSchema,
  resultVersionId: pageVersionIdSchema.nullable(),
  replayed: z.boolean()
});

export type ProposalOutcome = z.infer<typeof proposalOutcomeSchema>;
