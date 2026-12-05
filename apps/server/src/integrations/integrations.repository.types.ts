import type { NoteId, PageId, SourceId } from '../api/ids.ts';
import type {
  IntegrationImport,
  IntegrationImportId
} from './entities/integration-import.entity.ts';
import type { IntegrationNote, IntegrationPlan } from './entities/integration-plan.entity.ts';

/** A staged note with the fingerprint of its original bytes. */
export interface StagedNote {
  readonly note: IntegrationNote;
  readonly fingerprint: string;
}

/** A staged note with the original files it references. */
export interface StagedContent extends StagedNote {
  readonly files: readonly StagedFile[];
}

interface StagedFile {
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
