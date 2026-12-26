import { Injectable } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';

import type { SourceId } from '#api/ids';
import type { Transaction } from '#core/database';
import { parseStored, stringify } from '#core/workflows';
import {
  integration_import_files,
  integration_import_notes,
  integration_imports,
  integration_receipts,
  projects
} from '#schema';

import { integrationImportSchema } from './entities/integration-import.entity.ts';
import type {
  IntegrationImport,
  IntegrationImportId
} from './entities/integration-import.entity.ts';
import { integrationNoteSchema } from './entities/integration-plan.entity.ts';
import type {
  StagedNote,
  StagedContent,
  IntegrationReceipt,
  StagedImport
} from './integrations.repository.types.ts';

/** The saved progress; the row's own column says when it was staged. */
const storedStateSchema = integrationImportSchema.omit({ createdAtMs: true });

const stateColumns = {
  state: integration_imports.state,
  createdAtMs: integration_imports.created_at
};

const readState = ({ state, createdAtMs }: { state: string; createdAtMs: number }) => ({
  ...parseStored(storedStateSchema, state),
  createdAtMs: Number(createdAtMs)
});

/** Staged imports, their notes and files, and publication receipts; every method takes the caller's transaction. */
@Injectable()
export class IntegrationsRepository {
  async state(tx: Transaction, id: IntegrationImportId): Promise<IntegrationImport | undefined> {
    const row = await tx
      .select(stateColumns)
      .from(integration_imports)
      .where(eq(integration_imports.id, id))
      .get();

    return row && readState(row);
  }

  /** Most recently staged imports first. */
  async states(tx: Transaction, limit: number): Promise<IntegrationImport[]> {
    return (
      await tx
        .select(stateColumns)
        .from(integration_imports)
        .orderBy(desc(integration_imports.created_at), desc(integration_imports.id))
        .limit(limit)
        .all()
    ).map(readState);
  }

  async stage(tx: Transaction, { state, plan, fingerprints }: StagedImport): Promise<void> {
    await tx
      .insert(integration_imports)
      .values({
        id: state.id,
        provider_id: state.providerId,
        source_key: state.sourceKey,
        project_id: state.projectId,
        state: stringify(state),
        created_at: state.createdAtMs
      })
      .run();

    for (const note of plan.notes)
      await tx
        .insert(integration_import_notes)
        .values({
          import_id: state.id,
          key: note.key,
          payload: JSON.stringify(note),
          fingerprint: fingerprints[note.key]!
        })
        .run();

    for (const file of plan.files)
      await tx
        .insert(integration_import_files)
        .values({ import_id: state.id, path: file.path, content: file.content })
        .run();
  }

  /** Saves progress. The state keeps its chosen project; the column follows only a live project. */
  async progress(tx: Transaction, state: IntegrationImport): Promise<void> {
    const projectId =
      state.projectId === null
        ? null
        : ((
            await tx
              .select({ id: projects.id })
              .from(projects)
              .where(eq(projects.id, state.projectId))
              .get()
          )?.id ?? null);

    await tx
      .update(integration_imports)
      .set({ state: stringify(state), project_id: projectId })
      .where(eq(integration_imports.id, state.id))
      .run();
  }

  async note(
    tx: Transaction,
    id: IntegrationImportId,
    key: string
  ): Promise<StagedNote | undefined> {
    const row = await tx
      .select()
      .from(integration_import_notes)
      .where(and(eq(integration_import_notes.import_id, id), eq(integration_import_notes.key, key)))
      .get();

    return (
      row && {
        note: parseStored(integrationNoteSchema, row.payload),
        fingerprint: row.fingerprint
      }
    );
  }

  async content(
    tx: Transaction,
    id: IntegrationImportId,
    key: string
  ): Promise<StagedContent | undefined> {
    const staged = await this.note(tx, id, key);

    if (!staged) return undefined;

    const files = await tx
      .select()
      .from(integration_import_files)
      .where(
        and(
          eq(integration_import_files.import_id, id),
          inArray(integration_import_files.path, [staged.note.key, ...staged.note.attachments])
        )
      )
      .all();

    return {
      ...staged,
      files: files.map((file) => ({
        path: file.path,
        content: file.content,
        sourceId: file.source_id
      }))
    };
  }

  async retainSource(
    tx: Transaction,
    id: IntegrationImportId,
    path: string,
    sourceId: SourceId
  ): Promise<void> {
    await tx
      .update(integration_import_files)
      .set({ source_id: sourceId })
      .where(
        and(eq(integration_import_files.import_id, id), eq(integration_import_files.path, path))
      )
      .run();
  }

  async receipt(tx: Transaction, identity: string): Promise<IntegrationReceipt | undefined> {
    const row = await tx
      .select()
      .from(integration_receipts)
      .where(eq(integration_receipts.identity, identity))
      .get();

    return (
      row && {
        identity: row.identity,
        fingerprint: row.fingerprint,
        importId: row.import_id,
        noteId: row.note_id,
        pageId: row.page_id
      }
    );
  }

  /** Records a receipt; an existing identity keeps its note and import and takes the new page and fingerprint. */
  async retainReceipt(tx: Transaction, receipt: IntegrationReceipt): Promise<void> {
    await tx
      .insert(integration_receipts)
      .values({
        identity: receipt.identity,
        fingerprint: receipt.fingerprint,
        import_id: receipt.importId,
        note_id: receipt.noteId,
        page_id: receipt.pageId
      })
      .onConflictDoUpdate({
        target: integration_receipts.identity,
        set: { page_id: receipt.pageId, fingerprint: receipt.fingerprint }
      })
      .run();
  }
}
