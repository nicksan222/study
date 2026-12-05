import type { z } from 'zod';

import type { ProjectId } from '../../api/ids.ts';
import type { TransformSnapshot } from '../entities/page-transform.entity.ts';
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
