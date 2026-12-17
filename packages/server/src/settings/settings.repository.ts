import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import type { Transaction } from '#core/database/database.service';
import { preferences } from '#core/database/index';

import { catalogSnapshotSchema } from './settings.repository.schema.ts';
import type { CatalogSnapshot, PreferenceScope } from './settings.repository.types.ts';

const catalogScope = 'model-catalog';

const catalogKey = 'snapshot';

const emptySnapshot: CatalogSnapshot = { catalog: {}, recommendations: [], dismissed: [] };

/** Preferences are JSON values keyed within a scope; each scope holds one settings record. */
@Injectable()
export class SettingsRepository {
  async preference(tx: Transaction, scope: PreferenceScope): Promise<Record<string, unknown>> {
    return Object.fromEntries(
      (await tx.select().from(preferences).where(eq(preferences.scope, scope)).all()).map((row) => [
        row.key,
        z.json().parse(JSON.parse(row.value))
      ])
    );
  }

  /** Saves the record as the whole scope, removing absent keys. */
  async replace(tx: Transaction, scope: PreferenceScope, value: object): Promise<void> {
    await tx.delete(preferences).where(eq(preferences.scope, scope)).run();
    await this.patch(tx, scope, value);
  }

  /** Saves only the keys the patch defines. */
  async patch(tx: Transaction, scope: PreferenceScope, value: object): Promise<void> {
    for (const [key, setting] of Object.entries(value))
      if (setting !== undefined) await this.put(tx, scope, key, JSON.stringify(setting));
  }

  async catalogSnapshot(tx: Transaction): Promise<CatalogSnapshot> {
    const row = await tx
      .select({ value: preferences.value })
      .from(preferences)
      .where(and(eq(preferences.scope, catalogScope), eq(preferences.key, catalogKey)))
      .get();

    return row ? catalogSnapshotSchema.parse(JSON.parse(row.value)) : emptySnapshot;
  }

  async saveCatalogSnapshot(tx: Transaction, snapshot: CatalogSnapshot): Promise<void> {
    await this.put(
      tx,
      catalogScope,
      catalogKey,
      JSON.stringify(catalogSnapshotSchema.parse(snapshot))
    );
  }

  private async put(tx: Transaction, scope: string, key: string, value: string): Promise<void> {
    await tx
      .insert(preferences)
      .values({ scope, key, value })
      .onConflictDoUpdate({ target: [preferences.scope, preferences.key], set: { value } })
      .run();
  }
}
