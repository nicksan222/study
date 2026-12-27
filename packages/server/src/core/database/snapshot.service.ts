import { Injectable } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';

import type { DiscoveredSnapshotHost } from './database.types.ts';
import { RestoreFiles } from './snapshots/restore-files.ts';
import type { Snapshot } from './snapshots/snapshot.ts';
import { SnapshotHost, SnapshotStrategy } from './strategies/snapshot.strategy.ts';

/**
 * Snapshots of a library on the running host, through its one discovered `@SnapshotHost()`
 * strategy. Discovery waits for the first use: a restore is applied while the database module
 * initializes, before any bootstrap hook.
 */
@Injectable()
export class SnapshotService {
  private discovered?: DiscoveredSnapshotHost;

  constructor(private readonly discovery: DiscoveryService) {}

  /** The private files of this host. */
  get host(): SnapshotStrategy {
    return this.selected.strategy;
  }

  get atomicReplace(): boolean {
    return this.selected.options.atomicReplace;
  }

  /** The backup and restore files beside `library`. */
  files(library: string): RestoreFiles {
    return new RestoreFiles(this.host, library);
  }

  /** Lends `work` the validated database file at `path` and closes it afterwards. */
  async use<T>(path: string, work: (snapshot: Snapshot) => T | Promise<T>): Promise<T> {
    const snapshot = await this.host.open(path);

    try {
      return await work(snapshot);
    } finally {
      snapshot.close();
    }
  }

  private get selected(): DiscoveredSnapshotHost {
    return (this.discovered ??= this.discover());
  }

  private discover(): DiscoveredSnapshotHost {
    const [wrapper, ...others] = this.discovery.getProviders({ metadataKey: SnapshotHost.KEY });

    if (!wrapper) throw new Error('No snapshot host is registered');

    if (others.length) throw new Error('More than one snapshot host is registered');

    const options = this.discovery.getMetadataByDecorator(SnapshotHost, wrapper);
    const strategy: unknown = wrapper.instance;

    if (!options || !(strategy instanceof SnapshotStrategy))
      throw new Error(`${wrapper.name} is not a snapshot host`);

    return { strategy, options };
  }
}
