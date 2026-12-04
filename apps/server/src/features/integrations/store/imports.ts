/** @file Stores integration import state with its staged notes and original files. */

import { StudyError, integrationImportSchema } from '@study/contracts';
import type { integrationImportIdSchema, integrationPlanSchema } from '@study/contracts';
import {
  eq,
  integration_import_files,
  integration_import_notes,
  integration_imports
} from '@study/db';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

type ImportState = typeof integrationImportSchema.Type;

const stateJson = Schema.fromJsonString(Schema.toCodecJson(integrationImportSchema));

const decodeState = (state: string) => Schema.decodeUnknownSync(stateJson)(state);

/** Import state row access over one transaction. */
export function makeImportRows({ db, clock }: StoreResources) {
  return {
    importState(id: typeof integrationImportIdSchema.Type) {
      const row = db.orm.query.integration_imports
        .findFirst({ columns: { state: true }, where: { id } })
        .sync();

      if (!row) throw new StudyError('not_found', 'integrationImport not found');

      return decodeState(row.state);
    },

    importStates(limit: number) {
      return db.orm.query.integration_imports
        .findMany({
          columns: { state: true },
          orderBy: { created_at: 'desc', id: 'desc' },
          limit
        })
        .sync()
        .map((row) => decodeState(row.state));
    },

    stageImport({
      state,
      plan,
      fingerprints
    }: {
      state: ImportState;
      plan: typeof integrationPlanSchema.Type;
      fingerprints: Readonly<Record<string, string>>;
    }) {
      db.orm
        .insert(integration_imports)
        .values({
          id: state.id,
          provider_id: state.providerId,
          source_key: state.sourceKey,
          project_id: state.projectId,
          state: Schema.encodeSync(stateJson)(state),
          created_at: clock.currentTimeMillisUnsafe()
        })
        .run();

      for (const note of plan.notes)
        db.orm
          .insert(integration_import_notes)
          .values({
            import_id: state.id,
            key: note.key,
            payload: JSON.stringify(note),
            fingerprint: fingerprints[note.key]!
          })
          .run();

      for (const file of plan.files)
        db.orm
          .insert(integration_import_files)
          .values({ import_id: state.id, path: file.path, content: file.content })
          .run();
    },

    saveImport(state: ImportState) {
      // The chosen scope stays immutable in the receipt; this FK tracks only a live project.
      const projectId =
        state.projectId === null
          ? null
          : (db.orm.query.projects
              .findFirst({ columns: { id: true }, where: { id: state.projectId } })
              .sync()?.id ?? null);

      db.orm
        .update(integration_imports)
        .set({ state: Schema.encodeSync(stateJson)(state), project_id: projectId })
        .where(eq(integration_imports.id, state.id))
        .run();
    }
  };
}
