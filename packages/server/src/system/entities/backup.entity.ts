import { z } from 'zod';

import { binaryBytesSchema } from '../../api/wire.ts';

export const MAX_BACKUP_BYTES = 64 * 1024 * 1024;

export const MAX_MANAGED_BACKUPS = 8;

const uuid = () =>
  z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

export const backupIdSchema = uuid().brand<'BackupId'>();

export type BackupId = z.infer<typeof backupIdSchema>;

export const restoreTokenSchema = uuid().brand<'RestoreToken'>();

export const backupDigestSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const backupScopeSchema = z.object({
  materials: z.int(),
  versions: z.int(),
  pages: z.int(),
  pageVersions: z.int(),
  extractions: z.int(),
  pageRetirements: z.int(),
  sources: z.int(),
  collections: z.int(),
  notes: z.int(),
  annotations: z.int(),
  quizAttempts: z.int(),
  cardReviews: z.int(),
  practiceSlots: z.int(),
  tombstones: z.int(),
  historyPrunes: z.int(),
  prunedVersions: z.int()
});

export type BackupScope = z.infer<typeof backupScopeSchema>;

export const backupManifestSchema = z.object({
  format: z.literal('study-managed-backup'),
  version: z.literal(2),
  id: backupIdSchema,
  createdAtMs: z.int(),
  schema: backupDigestSchema,
  sha256: backupDigestSchema,
  bytes: z.int().min(1).max(MAX_BACKUP_BYTES),
  scope: backupScopeSchema,
  credentials: z.literal('excluded'),
  nativeWork: z.literal('preserved')
});

export type BackupManifest = z.infer<typeof backupManifestSchema>;

export const listedBackupSchema = backupManifestSchema.extend({ schemaCompatible: z.boolean() });

export type ListedBackup = z.infer<typeof listedBackupSchema>;

export const restorePreviewSchema = z.object({
  token: restoreTokenSchema,
  backup: backupManifestSchema,
  current: backupScopeSchema,
  target: backupDigestSchema,
  requiresRestart: z.literal(true),
  requiresSignIn: z.literal(true),
  replacesAllContent: z.literal(true),
  backupRetainsDeletedContent: z.literal(true),
  blockedByCurrentBarriers: z.boolean()
});

export type RestorePreview = z.infer<typeof restorePreviewSchema>;

const restoreStates = [
  'idle',
  'restart-required',
  'applied',
  'target-changed',
  'activation-failed'
] as const;

export const restoreStatusSchema = z.object({
  state: z.enum(restoreStates),
  backupId: backupIdSchema.nullable(),
  recoveryCopy: z.boolean()
});

export type RestoreStatus = z.infer<typeof restoreStatusSchema>;

/** Base64 backup bytes; clients never choose a server filesystem path. */
export const backupBytesSchema = z.string().max(Math.ceil((MAX_BACKUP_BYTES + 16384) / 3) * 4);

/** A sanitized SQLite image of the live library, carried as bytes. */
export const libraryFileSchema = binaryBytesSchema.refine(
  (bytes) => bytes.length <= MAX_BACKUP_BYTES
);
