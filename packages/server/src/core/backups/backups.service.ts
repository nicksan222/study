import type {
  AcceptRestoreInput,
  BackupId,
  BackupManifest,
  ListedBackup,
  RestorePreview,
  RestoreStatus
} from '#system/api';

/**
 * Host port: managed backups of the library and the acceptance of a restore, which is applied
 * at the next start. A host without backups rejects each operation as `unsupported`.
 */
export abstract class BackupsService {
  abstract create(): Promise<BackupManifest>;
  abstract list(): Promise<ListedBackup[]>;
  /** The artifact as base64. */
  abstract read(id: BackupId): Promise<string>;
  abstract import(bytes: string): Promise<BackupManifest>;
  abstract delete(id: BackupId): Promise<void>;
  abstract previewRestore(id: BackupId): Promise<RestorePreview>;
  abstract accept(input: AcceptRestoreInput): Promise<RestoreStatus>;
  abstract status(): Promise<RestoreStatus>;
  abstract discardRecovery(): Promise<void>;
}
