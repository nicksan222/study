import type { z } from 'zod';

import type { revisionSchema } from './workflow-configuration.schema.ts';

export type ConfigurationRevision = z.output<typeof revisionSchema>;
