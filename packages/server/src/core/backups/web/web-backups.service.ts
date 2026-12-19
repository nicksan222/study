import { Injectable } from '@nestjs/common';

import { StudyError } from '#api/errors';
import type { ListedBackup, RestoreStatus } from '#system/api';

import { BackupsService } from '../backups.service.ts';

/** The browser keeps no backup files: it lists none and no restore is ever pending. */
@Injectable()
export class WebBackupsService extends BackupsService {
  create = unsupported;
  read = unsupported;
  import = unsupported;
  delete = unsupported;
  previewRestore = unsupported;
  accept = unsupported;
  discardRecovery = unsupported;

  async list(): Promise<ListedBackup[]> {
    return [];
  }

  async status(): Promise<RestoreStatus> {
    return { state: 'idle', backupId: null, recoveryCopy: false };
  }
}

async function unsupported(): Promise<never> {
  throw new StudyError('unsupported', 'Backups are unavailable in the browser');
}
