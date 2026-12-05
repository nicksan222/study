import { z } from 'zod';

export const healthSchema = z.object({
  protocolVersion: z.number(),
  workersRunning: z.boolean(),
  testMode: z.boolean()
});

export type Health = z.infer<typeof healthSchema>;
