import { Injectable } from '@nestjs/common';

import { RestoreActivation } from '../restore-activation.ts';

/** The browser keeps no backups, so no restore ever awaits activation. */
@Injectable()
export class WebRestoreActivation extends RestoreActivation {
  async activate(): Promise<void> {}

  async appliedGeneration(): Promise<undefined> {
    return undefined;
  }
}
