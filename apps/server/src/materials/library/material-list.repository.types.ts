import type { materialsInputSchema } from '@study/contracts';
import type { z } from 'zod';

export type MaterialListInput = z.output<typeof materialsInputSchema>;
