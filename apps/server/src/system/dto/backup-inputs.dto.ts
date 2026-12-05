import { z } from 'zod';

import {
  backupBytesSchema,
  backupDigestSchema,
  backupIdSchema,
  restoreTokenSchema
} from '../entities/backup.entity.ts';

export const backupInputSchema = z.object({ id: backupIdSchema });

export type BackupInput = z.infer<typeof backupInputSchema>;

export const importBackupInputSchema = z.object({ bytes: backupBytesSchema });

export type ImportBackupInput = z.infer<typeof importBackupInputSchema>;

export const acceptRestoreSchema = z.object({
  token: restoreTokenSchema,
  backupId: backupIdSchema,
  sha256: backupDigestSchema,
  target: backupDigestSchema,
  acknowledgeReplacement: z.literal(true)
});

export type AcceptRestoreInput = z.infer<typeof acceptRestoreSchema>;
