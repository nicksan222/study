import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import type { Transaction } from '#core/database/database.service';
import { syncBinding } from '#core/database/index';

import type { SyncBinding as Binding } from './sync.repository.types.ts';

/** Persists the one remote database the library replicates with, credentials included. */
@Injectable()
export class SyncRepository {
  binding(tx: Transaction): Promise<Binding | undefined> {
    return tx.orm.select().from(syncBinding).get();
  }

  async bind(tx: Transaction, binding: Omit<Binding, 'id'>): Promise<void> {
    const row = { id: 1, ...binding };

    await tx.orm
      .insert(syncBinding)
      .values(row)
      .onConflictDoUpdate({ target: syncBinding.id, set: row })
      .run();
  }

  async unbind(tx: Transaction): Promise<void> {
    await tx.orm.delete(syncBinding).where(eq(syncBinding.id, 1)).run();
  }
}
