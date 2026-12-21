import { Injectable } from '@nestjs/common';

import { syncUnavailable } from '../errors.ts';
import { LibraryImage } from '../library-image.repository.ts';
import type { RestoreState } from '../sync.types.ts';

/**
 * The browser host does not sync. It cannot take a provider's loopback redirect, and it has no
 * rebuild of the library into a separate file: pages read from the live database can keep, in
 * free space, content deleted before, such as signed-out credentials. Nothing is read or sent.
 */
@Injectable()
export class WebLibraryImage extends LibraryImage {
  readonly capabilities = { connect: false, apply: false };

  open(): Promise<never> {
    return Promise.reject(syncUnavailable());
  }

  async restartPending(): Promise<boolean> {
    return false;
  }

  async restoreState(): Promise<RestoreState> {
    return 'abandoned';
  }
}
