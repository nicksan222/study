/** @file Stores settings as JSON values grouped by preference scope, including the model catalog snapshot. */

import {
  modelCatalogSchema,
  modelSuggestionsSchema,
  modelUpdateSchema,
  voiceSettingsPatchSchema,
  agentRulesSchema,
  appSettingsSchema,
  appearancePreferencesPatchSchema,
  concurrencySettingsSchema,
  llmSettingsSchema,
  materialSettingsSchema,
  quizSettingsSchema,
  reviewSettingsSchema,
  workspacePreferencesSchema
} from '@study/contracts';
import { preferences, sql } from '@study/db';
import { catalogIdentitiesSchema, defineStore, storeMutation, storeQuery } from '@study/server';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

/** Upsert one encoded preference inside its owning store transaction. */
function writePreference(db: StoreResources['db'], scope: string, key: string, value: string) {
  db.orm
    .insert(preferences)
    .values({ scope, key, value })
    .onConflictDoUpdate({ target: [preferences.scope, preferences.key], set: { value } })
    .run();
}

const decodeJson = Schema.decodeUnknownSync(Schema.MutableJson);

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

const catalogScope = 'model-catalog';

const catalogKey = 'snapshot';

export const ModelUpdatesStore = defineStore({
  name: 'study/ModelUpdatesStore',
  entity: { singular: 'modelUpdate', plural: 'modelUpdates' },
  make: ({ db }) => ({
    queries: {
      snapshot: storeQuery({
        role: 'required',
        input: Schema.Void,
        output: snapshot,
        run: () => {
          const row = db.orm
            .select({ value: preferences.value })
            .from(preferences)
            .where(
              sql`${preferences.scope} = ${catalogScope} AND ${preferences.key} = ${catalogKey}`
            )
            .get();

          return row ? decode(row.value) : { catalog: {}, recommendations: [], dismissed: [] };
        }
      })
    },
    mutations: {
      save: storeMutation({
        changes: ['settings'],
        input: snapshot,
        output: Schema.Void,
        run: (state) => writePreference(db, catalogScope, catalogKey, encode(state))
      })
    }
  })
});

export const SettingsStore = defineStore({
  name: 'study/SettingsStore',
  entity: { singular: 'preference', plural: 'preferences' },
  make: ({ db }) => {
    /** Save a validated record as the whole scope, removing keys it no longer has. */
    const replace = <S extends Schema.ConstraintDecoder<unknown>>(scope: string, input: S) => ({
      changes: ['settings'] as const,
      input,
      output: Schema.Void,
      run: (value: S['Type']) => {
        db.orm
          .delete(preferences)
          .where(sql`scope = ${scope}`)
          .run();

        for (const [key, setting] of Object.entries(value as object))
          db.orm.run(
            sql`INSERT INTO preferences (scope, key, value) VALUES (${scope}, ${key}, ${JSON.stringify(setting)})`
          );
      }
    });
    /** Save only the keys a validated patch defines. */
    const patch = <S extends Schema.ConstraintDecoder<unknown>>(scope: string, input: S) => ({
      changes: ['settings'] as const,
      input,
      output: Schema.Void,
      run: (value: S['Type']) => {
        for (const [key, setting] of Object.entries(value as object))
          if (setting !== undefined) writePreference(db, scope, key, JSON.stringify(setting));
      }
    });

    return {
      queries: {
        preference: storeQuery({
          role: 'required',
          input: Schema.String,
          output: Schema.Record(Schema.String, Schema.MutableJson),
          run: (scope) =>
            Object.fromEntries(
              db.orm
                .select()
                .from(preferences)
                .where(sql`scope = ${scope}`)
                .all()
                .map((row) => [row.key, decodeJson(JSON.parse(row.value))])
            )
        })
      },
      mutations: {
        saveVoiceSettings: storeMutation(patch('voice', voiceSettingsPatchSchema)),
        saveAgentRules: storeMutation(replace('agent-rules', agentRulesSchema)),
        saveQuizSettings: storeMutation(replace('quiz', quizSettingsSchema)),
        saveWorkspacePreferences: storeMutation(replace('workspace', workspacePreferencesSchema)),
        saveConcurrencySettings: storeMutation(replace('concurrency', concurrencySettingsSchema)),
        saveAppearancePreferences: storeMutation(
          patch('appearance', appearancePreferencesPatchSchema)
        ),
        saveAppSettings: storeMutation(replace('app', appSettingsSchema)),
        saveLlmSettings: storeMutation(replace('llm', llmSettingsSchema)),
        saveMaterialSettings: storeMutation(replace('material', materialSettingsSchema)),
        saveReviewSettings: storeMutation(replace('review', reviewSettingsSchema))
      }
    };
  }
});
