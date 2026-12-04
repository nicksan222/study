/** @file Reads and writes the model catalog snapshot. */

import { modelCatalogSchema, modelSuggestionsSchema, modelUpdateSchema } from '@study/contracts';
import { catalogIdentitiesSchema } from '@study/server';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

import { writePreference } from './preferences.ts';

const snapshot = Schema.Struct({
  catalog: modelCatalogSchema,
  chatAccount: Schema.optionalKey(Schema.NullOr(Schema.String)),
  identities: Schema.optionalKey(catalogIdentitiesSchema),
  suggestions: Schema.optionalKey(modelSuggestionsSchema),
  recommendations: Schema.Array(modelUpdateSchema),
  dismissed: Schema.Array(modelUpdateSchema)
});

export type CatalogSnapshot = typeof snapshot.Type;

const encode = Schema.encodeSync(Schema.fromJsonString(snapshot));

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(snapshot));

const scope = 'model-catalog';

const key = 'snapshot';

/** Model catalog snapshot access over one transaction. */
export function makeCatalogRows({ db }: StoreResources) {
  return {
    /** The stored snapshot, decoded from its JSON text, or an empty one. */
    catalogSnapshot(): CatalogSnapshot {
      const row = db.orm.query.preferences
        .findFirst({ columns: { value: true }, where: { scope, key } })
        .sync();

      return row ? decode(row.value) : { catalog: {}, recommendations: [], dismissed: [] };
    },

    saveCatalogSnapshot(state: CatalogSnapshot) {
      writePreference(db, scope, key, encode(state));
    }
  };
}
