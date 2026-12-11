import { z } from 'zod';

import { assistantContextBudget } from '../support/assistant-context-budget.shared.ts';

export const compactionInputSchema = z.object({
  previous: z.string(),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string() }))
});

export const compactionOutputSchema = z.string().min(1).max(assistantContextBudget.summary);
