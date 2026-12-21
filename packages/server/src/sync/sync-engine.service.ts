import { Injectable } from '@nestjs/common';

import { BackupParticipants } from '#core/backups';
import { DatabaseService } from '#core/database';
import type { Transaction } from '#core/database';
import { backupDigestSchema } from '#system/api';

import { invalidLibrary, invalidRemote, remoteMissing, syncConflict } from './errors.ts';
import { LibraryImage } from './library-image.repository.ts';
import {
  CHUNK_BYTES,
  chunkLength,
  decide,
  decodeManifest,
  encodeManifest,
  remoteChunk,
  sha256
} from './support/manifest.ts';
import type { SyncAction } from './support/manifest.ts';
import type { RemoteStore } from './support/remote-store.ts';
import type { Head, LibraryPages, LocalImage } from './sync.types.ts';

const HEAD = 'head';

async function describe(
  pages: LibraryPages,
  keep: (hash: string) => boolean = () => false
): Promise<LocalImage> {
  const { pageSize, pageCount } = pages;
  const size = pageSize * pageCount;
  const chunks: string[] = [];
  const kept = new Map<string, Uint8Array<ArrayBuffer>>();

  for (let index = 0; index * CHUNK_BYTES < size; index++) {
    const bytes = remoteChunk(
      index,
      new Uint8Array(await pages.read(index * CHUNK_BYTES, chunkLength(size, index)))
    );
    const hash = await sha256(bytes);

    chunks.push(hash);

    if (keep(hash)) kept.set(hash, bytes);
  }

  const manifest = { pageSize, pageCount, chunks };

  return { manifest, hash: await sha256(encodeManifest(manifest)), kept };
}

/**
 * Keeps the library file in step with a remote copy: fixed 1 MiB chunks named by SHA-256, a
 * manifest per image, and a `head` naming the current manifest, swapped conditionally. Only
 * chunks the other side lacks are transferred. Diverged copies are reported, never merged.
 * The remote is the caller's: each provider's connected account supplies its own store.
 * The image is prepared as a backup is: every backup participant removes what must stay on the
 * device, such as credentials, so neither the remote nor a device pulling from it ever has them.
 */
@Injectable()
export class SyncEngine {
  constructor(
    private readonly image: LibraryImage,
    private readonly participants: BackupParticipants,
    private readonly database: DatabaseService
  ) {}

  /** A pulled copy waits for a restart; the library cannot be read for sync until then. */
  restartPending(): Promise<boolean> {
    return this.image.restartPending();
  }

  /**
   * Pushes, pulls or does nothing depending on `last`, the manifest both sides last agreed on,
   * and returns the manifest they agree on now. Rejects with `syncConflict()` when both changed.
   */
  async sync(
    remote: RemoteStore,
    last: string | undefined
  ): Promise<{ action: Exclude<SyncAction, 'conflict'>; manifest: string }> {
    const head = await this.head(remote);
    const local = await this.image.open(this.prepare, (pages) => describe(pages));
    const action = decide(last, head?.manifest, local.hash);

    if (action === 'conflict') throw syncConflict();

    if (action === 'push') return { action, manifest: await this.push(remote, head) };

    if (action === 'pull') return { action, manifest: await this.pull(remote, head) };

    return { action, manifest: local.hash };
  }

  /** Uploads the chunks the remote lacks, then moves `head` from `expected` to the new manifest. */
  async push(remote: RemoteStore, expected?: Head): Promise<string> {
    const stored = new Set(
      (await remote.list('chunks/')).map((name) => name.slice('chunks/'.length))
    );
    const local = await this.image.open(this.prepare, (pages) =>
      describe(pages, (hash) => !stored.has(hash))
    );

    for (const [hash, bytes] of local.kept) await remote.put(`chunks/${hash}`, bytes);

    await remote.put(`manifests/${local.hash}`, encodeManifest(local.manifest));
    await remote.put(HEAD, new TextEncoder().encode(local.hash), expected?.version ?? 'absent');

    return local.hash;
  }

  /** Downloads the chunks that differ from the local image and applies them over it. */
  async pull(remote: RemoteStore, head?: Head): Promise<string> {
    const current = head ?? (await this.head(remote));

    if (!current) throw remoteMissing();

    const manifest = decodeManifest(await this.verified(remote, 'manifests/', current.manifest));

    if (!manifest) throw invalidRemote();

    const local = await this.image.open(this.prepare, (pages) => describe(pages));

    const size = manifest.pageSize * manifest.pageCount;
    const changed = new Map<number, Uint8Array>();

    for (const [index, hash] of manifest.chunks.entries()) {
      if (local.manifest.chunks[index] === hash) continue;

      const bytes = await this.verified(remote, 'chunks/', hash);

      if (bytes.length !== chunkLength(size, index)) throw invalidRemote();

      changed.set(index, bytes);
    }

    await this.image.open(this.prepare, async (pages) => {
      // The image must still be the one diffed above, or unchanged chunks would be wrong.
      if ((await describe(pages)).hash !== local.hash) throw syncConflict();

      await pages.apply(manifest.pageSize, manifest.pageCount, changed);
    });

    return current.manifest;
  }

  private readonly prepare = async (tx: Transaction): Promise<void> => {
    if (!(await this.participants.sanitize(tx))) throw invalidLibrary();

    await this.database.forgetRevisions(tx);
  };

  private async head(remote: RemoteStore): Promise<Head | undefined> {
    const stored = await remote.get(HEAD);

    if (!stored) return undefined;

    const manifest = backupDigestSchema.safeParse(new TextDecoder().decode(stored.bytes));

    if (!manifest.success) throw invalidRemote();

    return { manifest: manifest.data, version: stored.version };
  }

  /** The object named by its content hash, rejected unless its bytes still hash to that name. */
  private async verified(remote: RemoteStore, prefix: string, hash: string): Promise<Uint8Array> {
    const stored = await remote.get(prefix + hash);

    if (!stored || (await sha256(new Uint8Array(stored.bytes))) !== hash) throw invalidRemote();

    return stored.bytes;
  }
}
