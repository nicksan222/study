import { z } from 'zod';

import { agentRunIdSchema } from '../../workflows/dto/agent-progress.dto.ts';

const count = z.int().min(0);

const usageCountsSchema = z.object({
  input: count,
  cacheRead: count,
  cacheWrite: count,
  output: count,
  reasoning: count,
  incomplete: z.boolean()
});

export const usageRecordSchema = z.object({
  id: z.string(),
  runId: agentRunIdSchema,
  agent: z.string(),
  provider: z.string(),
  model: z.string(),
  timestamp: count,
  ...usageCountsSchema.shape
});

export type UsageRecord = z.infer<typeof usageRecordSchema>;

const totals = {
  input: count,
  cacheRead: count,
  cacheWrite: count,
  output: count,
  reasoning: count,
  requests: count,
  runs: count,
  incomplete: count
};

const breakdown = z.object({ key: z.string(), provider: z.string(), ...totals });

export const usageReportSchema = z.object({
  generatedAt: count,
  totals: z.object(totals),
  providers: z.array(z.string()),
  models: z.array(breakdown),
  agents: z.array(breakdown),
  days: z.array(z.object({ key: z.string(), ...totals }))
});

export type UsageReport = z.infer<typeof usageReportSchema>;
