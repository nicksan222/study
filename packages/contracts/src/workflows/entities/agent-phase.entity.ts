import { z } from 'zod';

export const agentPhaseSchema = z.enum(['generating', 'preparing', 'compacting']);

export type AgentPhase = z.infer<typeof agentPhaseSchema>;
