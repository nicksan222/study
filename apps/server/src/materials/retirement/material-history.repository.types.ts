import type { z } from 'zod';

import type { historyOperationKeySchema } from '../dto/prune-history.dto.ts';

export type HistoryOperationKey = z.output<typeof historyOperationKeySchema>;
