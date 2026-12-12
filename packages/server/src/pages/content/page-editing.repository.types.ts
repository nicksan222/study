import type { z } from 'zod';

import type { createGeneratedSchema } from '../dto/create-page.dto.ts';

export type GeneratedMetadata = Pick<
  z.infer<typeof createGeneratedSchema>,
  'operation' | 'instruction' | 'language'
>;
