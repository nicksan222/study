import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { Transaction } from '../core/database/database.service.ts';
import { and, eq, preferences } from '../core/database/index.ts';
import { catalogSnapshotSchema } from './settings.repository.schema.ts';
import type { CatalogSnapshot, PreferenceScope } from './settings.repository.types.ts';

const catalogScope = 'model-catalog';

const catalogKey = 'snapshot';

const emptySnapshot: CatalogSnapshot = { catalog: {}, recommendations: [], dismissed: [] };

/** Preferences are JSON values keyed within a scope; each scope holds one settings record. */
@Injectable()
export class SettingsRepository {
  preference(tx: Transaction, scope: PreferenceScope): Record<string, unknown> {
    return Object.fromEntries(
      tx.orm
        .select()
        .from(preferences)
        .where(eq(preferences.scope, scope))
        .all()
        .map((row) => [row.key, z.json().parse(JSON.parse(row.value))])
    );
  }

  /** Saves the record as the whole scope, removing absent keys. */
  replace(tx: Transaction, scope: PreferenceScope, value: object): void {
    tx.orm.delete(preferences).where(eq(preferences.scope, scope)).run();
    this.patch(tx, scope, value);
  }

  /** Saves only the keys the patch defines. */
  patch(tx: Transaction, scope: PreferenceScope, value: object): void {
    for (const [key, setting] of Object.entries(value))
      if (setting !== undefined) this.put(tx, scope, key, JSON.stringify(setting));
  }

  catalogSnapshot(tx: Transaction): CatalogSnapshot {
    const row = tx.orm
      .select({ value: preferences.value })
      .from(preferences)
      .where(and(eq(preferences.scope, catalogScope), eq(preferences.key, catalogKey)))
      .get();

    return row ? catalogSnapshotSchema.parse(JSON.parse(row.value)) : emptySnapshot;
  }

  saveCatalogSnapshot(tx: Transaction, snapshot: CatalogSnapshot): void {
    this.put(tx, catalogScope, catalogKey, JSON.stringify(catalogSnapshotSchema.parse(snapshot)));
  }

  private put(tx: Transaction, scope: string, key: string, value: string): void {
    tx.orm
      .insert(preferences)
      .values({ scope, key, value })
      .onConflictDoUpdate({ target: [preferences.scope, preferences.key], set: { value } })
      .run();
  }
}
