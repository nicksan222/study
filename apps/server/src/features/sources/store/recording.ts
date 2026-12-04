/** @file Stores imported recording sources with request identity and validates their WAV payload before persistence. */

import type { NoteId, ProjectId, SourceId } from '@study/contracts';
import { StudyError } from '@study/contracts';
import * as tables from '@study/db';
import type { StoreResources } from '@study/server';
import { CryptoHasher } from 'bun';

import { validateRecordingImport as validateRecording } from '#server/features/sources/decoders/recording';

/** One imported recording, identified by its client request. */
export type RecordingImport = {
  requestId: string;
  projectId: ProjectId | null;
  noteId: NoteId;
  name: string;
  bytes: Uint8Array;
  durationMs: number;
};

function hash(input: RecordingImport) {
  return new CryptoHasher('sha256')
    .update(
      JSON.stringify([
        input.requestId,
        String(input.projectId),
        String(input.noteId),
        input.name,
        input.durationMs
      ])
    )
    .update(input.bytes)
    .digest();
}

/** Recording import receipt access over one transaction. */
export function makeRecordingImportRows({ db }: StoreResources) {
  return {
    /** The receipt of an earlier import with this request, if any. */
    findRecordingImport(requestId: string) {
      const row = db.orm.query.source_recording_imports
        .findFirst({ where: { request_id: requestId } })
        .sync();

      return row && { sourceId: row.source_id, hash: new Uint8Array(row.input_hash) };
    },

    /** Validates the recording and its note, returning the request's identity hash. */
    validateRecordingImport(input: RecordingImport) {
      validateRecording(input);

      if (
        !db.orm.query.notes.findFirst({ columns: { id: true }, where: { id: input.noteId } }).sync()
      )
        throw new StudyError('invalid_input', 'recording note does not belong to project');

      return hash(input);
    },

    saveRecordingImport(input: RecordingImport & { sourceId: SourceId; hash: Uint8Array }) {
      db.orm
        .insert(tables.source_recording_imports)
        .values({
          request_id: input.requestId,
          project_id: input.projectId,
          note_id: input.noteId,
          source_id: input.sourceId,
          input_hash: Buffer.from(input.hash),
          duration_ms: BigInt(input.durationMs)
        })
        .run();
    }
  };
}
