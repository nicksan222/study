import { Injectable } from '@nestjs/common';

import { RestoreActivation } from '../../restore-activation.ts';
import { activatePendingRestore, appliedRestoreGeneration } from './restore-activation.ts';

/** Restores staged in the `.backups` directory beside the library file. */
@Injectable()
export class FileRestoreActivation extends RestoreActivation {
  activate(path: string): Promise<void> {
    return activatePendingRestore(path);
  }

  appliedGeneration(path: string): Promise<string | undefined> {
    return appliedRestoreGeneration(path);
  }
}
