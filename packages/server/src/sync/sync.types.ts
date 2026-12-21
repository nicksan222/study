import type { BackupId } from '#system/api';

import type { Manifest, SyncAction } from './support/manifest.ts';

/** A stored object and the opaque version a conditional write compares against. */
export interface RemoteObject {
  readonly bytes: Uint8Array;
  readonly version: string;
}

/** What this host can do with sync: complete a provider's loopback sign-in and apply a pull. */
export interface SyncCapabilities {
  readonly connect: boolean;
  readonly apply: boolean;
}

/** A pulled copy staged as a restore: waiting for the next start, applied, or dropped there. */
export type RestoreState = 'pending' | 'applied' | 'abandoned';

/** One consistent byte image of the library file, held for the duration of `LibraryImage.open`. */
export interface LibraryPages {
  readonly pageSize: number;
  readonly pageCount: number;
  /** Up to `length` bytes of the image from `offset`, as stored in the file. */
  read(offset: number, length: number): Promise<Uint8Array<ArrayBuffer>>;
  /**
   * Writes an image of `pageCount` pages of `pageSize` bytes, one 1 MiB chunk at a time: the
   * chunk `chunk(index)` returns, or this image's own chunk at `index` in the remote format when
   * it returns `undefined`. The image is staged to replace the library at the next start, but
   * only while the library still holds what this image was copied from. Returns the staged
   * restore's id.
   */
  apply(
    pageSize: number,
    pageCount: number,
    chunk: (index: number) => Promise<Uint8Array | undefined>
  ): Promise<BackupId>;
}

export interface Head {
  readonly manifest: string;
  readonly version: string;
}

/** The local image as a manifest and the hash that names it. */
export interface LocalImage {
  readonly manifest: Manifest;
  readonly hash: string;
}

/** The manifests this device and the remote agreed on: the last confirmed, and one in flight. */
export interface Agreed {
  readonly last?: string;
  /** The local image this device held at `last`, where a start rewrote it; `last` otherwise. */
  readonly local?: string;
  /** A manifest this device was about to make the remote head; agreed if the head names it. */
  readonly pending?: string;
  /** The head's version at `last`, which a later head must follow to be pulled. */
  readonly version?: string;
}

export interface SyncOptions {
  /** Settles a conflict, or forces a direction: replace the remote copy or the local one. */
  readonly resolve?: 'push' | 'pull';
  /** Runs before a push moves the head, with the manifest it will name. */
  readonly intend?: (manifest: string) => Promise<void>;
}

export interface SyncResult {
  readonly action: Exclude<SyncAction, 'conflict'>;
  /** The manifest both sides agree on, once a pulled copy is applied. */
  readonly manifest: string;
  /** The local image that agreement stands for; a pull's is known once a start applied it. */
  readonly local?: string;
  /** The restore a pull staged; the pulled copy is the library once it is applied. */
  readonly restore?: BackupId;
  /** The head's version that agreement stands for. */
  readonly version?: string;
}
