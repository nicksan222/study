import { z } from 'zod';

import { sourceIdSchema } from '../../ids.ts';

export const sourcePreviewInputSchema = z.object({ id: sourceIdSchema });

export type SourcePreviewInput = z.infer<typeof sourcePreviewInputSchema>;
