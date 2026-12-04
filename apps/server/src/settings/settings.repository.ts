import { Injectable } from '@nestjs/common';
import { modelCatalogSchema, modelSuggestionsSchema, modelUpdateSchema } from '@study/contracts';
import { and, eq, preferences } from '@study/db';
import { z } from 'zod';

import type { Transaction } from '../core/database/database.service.ts';

const catalogIdentitySchema = z.object({
  id: z.string(),
  canonical: z.string(),
  family: z.string().optional(),
  releaseDate: z.string()
});

export const catalogIdentitiesSchema = z.record(z.string(), z.array(catalogIdentitySchema));

/** What a provider catalog said about each model, kept so later catalogs can name successors. */
export type CatalogIdentities = z.infer<typeof catalogIdentitiesSchema>;

export type CatalogIdentity = z.infer<typeof catalogIdentitySchema>;

const catalogSnapshotSchema = z.object({
  catalog: modelCatalogSchema,
  chatAccount: z.string().nullable().optional(),
  identities: catalogIdentitiesSchema.optional(),
  suggestions: modelSuggestionsSchema.optional(),
  recommendations: z.array(modelUpdateSchema),
  dismissed: z.array(modelUpdateSchema)
});

/** The last catalog refresh, the offers it produced and the offers the user dismissed. */
export type CatalogSnapshot = z.infer<typeof catalogSnapshotSchema>;

export type PreferenceScope =
  | 'voice'
  | 'agent-rules'
  | 'quiz'
  | 'workspace'
  | 'concurrency'
  | 'appearance'
  | 'app'
  | 'llm'
  | 'material'
  | 'review';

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

  /** Saves the record as the whole scope, removing keys it no longer has. */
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
