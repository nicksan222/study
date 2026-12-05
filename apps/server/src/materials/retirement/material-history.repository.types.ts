import type { historyOperationKeySchema } from '@study/contracts';
import type { z } from 'zod';

export type HistoryOperationKey = z.output<typeof historyOperationKeySchema>;
