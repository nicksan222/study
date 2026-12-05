import { Injectable } from '@nestjs/common';
import { integrationImportSchema, integrationNoteSchema } from '@study/contracts';
import type {
  IntegrationImport,
  IntegrationImportId,
  IntegrationNote,
  IntegrationPlan,
  NoteId,
  PageId,
  SourceId
} from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';
import {
  and,
  desc,
  eq,
  inArray,
  integration_import_files,
  integration_import_notes,
  integration_imports,
  integration_receipts,
  projects
} from '../core/database/index.ts';
import { parseStored, stringify } from '../core/workflows/schema-json.service.ts';

/** A staged note with the fingerprint of its original bytes. */
export interface StagedNote {
  readonly note: IntegrationNote;
  readonly fingerprint: string;
}

/** A staged note with the original files it references. */
export interface StagedContent extends StagedNote {
  readonly files: readonly StagedFile[];
}

export interface StagedFile {
  readonly path: string;
  /** Original bytes in base64. */
  readonly content: string;
  readonly sourceId: SourceId | null;
}

/** The durable identity of one external item and where it was published. */
export interface IntegrationReceipt {
  readonly identity: string;
  readonly fingerprint: string;
  readonly importId: IntegrationImportId;
  readonly noteId: NoteId | null;
  readonly pageId: PageId | null;
}

export interface StagedImport {
  readonly state: IntegrationImport;
  readonly plan: IntegrationPlan;
  readonly fingerprints: Readonly<Record<string, string>>;
}

/** Staged imports, their notes and files, and publication receipts; every method takes the caller's transaction. */
@Injectable()
export class IntegrationsRepository {
  state(tx: Transaction, id: IntegrationImportId): IntegrationImport | undefined {
    const row = tx.orm
      .select({ state: integration_imports.state })
      .from(integration_imports)
      .where(eq(integration_imports.id, id))
      .get();

    return row && parseStored(integrationImportSchema, row.state);
  }

  /** Most recently staged imports first. */
  states(tx: Transaction, limit: number): IntegrationImport[] {
    return tx.orm
      .select({ state: integration_imports.state })
      .from(integration_imports)
      .orderBy(desc(integration_imports.created_at), desc(integration_imports.id))
      .limit(limit)
      .all()
      .map((row) => parseStored(integrationImportSchema, row.state));
  }

  stage(tx: Transaction, { state, plan, fingerprints }: StagedImport, createdAt: number): void {
    tx.orm
      .insert(integration_imports)
      .values({
        id: state.id,
        provider_id: state.providerId,
        source_key: state.sourceKey,
        project_id: state.projectId,
        state: stringify(state),
        created_at: createdAt
      })
      .run();

    for (const note of plan.notes)
      tx.orm
        .insert(integration_import_notes)
        .values({
          import_id: state.id,
          key: note.key,
          payload: JSON.stringify(note),
          fingerprint: fingerprints[note.key]!
        })
        .run();

    for (const file of plan.files)
      tx.orm
        .insert(integration_import_files)
        .values({ import_id: state.id, path: file.path, content: file.content })
        .run();
  }

  /** Saves progress. The state keeps its chosen project; the column follows only a live project. */
  progress(tx: Transaction, state: IntegrationImport): void {
    const projectId =
      state.projectId === null
        ? null
        : (tx.orm
            .select({ id: projects.id })
            .from(projects)
            .where(eq(projects.id, state.projectId))
            .get()?.id ?? null);

    tx.orm
      .update(integration_imports)
      .set({ state: stringify(state), project_id: projectId })
      .where(eq(integration_imports.id, state.id))
      .run();
  }

  note(tx: Transaction, id: IntegrationImportId, key: string): StagedNote | undefined {
    const row = tx.orm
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

  content(tx: Transaction, id: IntegrationImportId, key: string): StagedContent | undefined {
    const staged = this.note(tx, id, key);

    if (!staged) return undefined;

    const files = tx.orm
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

  retainSource(tx: Transaction, id: IntegrationImportId, path: string, sourceId: SourceId): void {
    tx.orm
      .update(integration_import_files)
      .set({ source_id: sourceId })
      .where(
        and(eq(integration_import_files.import_id, id), eq(integration_import_files.path, path))
      )
      .run();
  }

  receipt(tx: Transaction, identity: string): IntegrationReceipt | undefined {
    const row = tx.orm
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
  retainReceipt(tx: Transaction, receipt: IntegrationReceipt): void {
    tx.orm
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
