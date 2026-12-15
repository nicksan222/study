import type { z } from 'zod';

import type {
  catalogIdentitiesSchema,
  catalogIdentitySchema,
  deviceSyncSchema,
  catalogSnapshotSchema
} from './settings.repository.schema.ts';

/** What a provider catalog said about each model, kept so later catalogs can name successors. */
export type CatalogIdentities = z.infer<typeof catalogIdentitiesSchema>;

export type CatalogIdentity = z.infer<typeof catalogIdentitySchema>;

/** The last catalog refresh, the offers it produced and the offers the user dismissed. */
export type CatalogSnapshot = z.infer<typeof catalogSnapshotSchema>;

export type DeviceSync = z.infer<typeof deviceSyncSchema>;

export type PreferenceScope =
  | 'voice'
  | 'agent-rules'
  | 'quiz'
  | 'workspace'
  | 'concurrency'
  | 'appearance'
  | 'app'
  | 'llm'
  | 'material'
  | 'review';
