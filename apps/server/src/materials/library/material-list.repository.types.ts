import type { z } from 'zod';

import type { materialsInputSchema } from '../dto/get-material.dto.ts';

export type MaterialListInput = z.output<typeof materialsInputSchema>;
