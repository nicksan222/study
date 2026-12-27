import { Injectable } from '@nestjs/common';

import { syncUnavailable } from '../errors.ts';
import { LibraryImage } from '../library-image.repository.ts';
import type { RestoreState } from '../sync.types.ts';

/**
 * The browser host does not sync: it cannot take a provider's loopback redirect. Nothing is read
 * or sent.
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
