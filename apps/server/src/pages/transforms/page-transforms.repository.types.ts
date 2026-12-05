import type { ProjectId, TransformSnapshot } from '@study/contracts';
import type { z } from 'zod';

import type { transformIntentSchema } from './page-transforms.repository.schema.ts';

export type TransformIntent = z.infer<typeof transformIntentSchema>;

export type TransformChange = {
  requestId: string;
  eventId?: string;
  cancel: boolean;
  errorKind: TransformSnapshot['errorKind'];
};

export type TransformMergeQuery = {
  projectId?: ProjectId;
  studyNotes?: boolean;
  pending: boolean;
  offset: number;
  limit: number;
};
