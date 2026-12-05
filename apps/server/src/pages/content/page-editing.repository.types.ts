import type { createGeneratedSchema } from '@study/contracts';
import type { z } from 'zod';

export type GeneratedMetadata = Pick<
  z.infer<typeof createGeneratedSchema>,
  'operation' | 'instruction' | 'language'
>;
