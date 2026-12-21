import type { Manifest } from './support/manifest.ts';

/** A stored object and the opaque version a conditional write compares against. */
export interface RemoteObject {
  readonly bytes: Uint8Array;
  readonly version: string;
}

/** One consistent byte image of the library file, held for the duration of `LibraryImage.open`. */
export interface LibraryPages {
  readonly pageSize: number;
  readonly pageCount: number;
  /** Up to `length` bytes of the image from `offset`, as stored in the file. */
  read(offset: number, length: number): Promise<Uint8Array>;
  /**
   * Replaces the 1 MiB chunks at the given indices and resizes the image to `pageCount` pages of
   * `pageSize` bytes, atomically; chunks past the new end are dropped. The image must not have
   * changed since it was diffed.
   */
  apply(
    pageSize: number,
    pageCount: number,
    chunks: ReadonlyMap<number, Uint8Array>
  ): Promise<void>;
}

export interface Head {
  readonly manifest: string;
  readonly version: string;
}

/** The local image as a manifest, and the chunks `keep` selects by hash. */
export interface LocalImage {
  readonly manifest: Manifest;
  readonly hash: string;
  readonly kept: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
}
