import type { NoteId, ProjectId, SourceId } from '../../../api/ids.ts';
import { bytes } from '../columns.ts';
import { check, defineTable, integer, sql, text } from '../schema-builder.ts';
import { defineSeeder } from '../seeder.ts';
import { notes } from './notes/notes.ts';
import { projects } from './sources/projects.ts';
import { source_blobs } from './sources/source-blobs.ts';
import { sources } from './sources/sources.ts';

// source_id deliberately has no foreign key: a receipt survives source deletion.
export const source_recording_imports = defineTable({ role: 'contributes', entity: 'source' })(
  'source_recording_imports',
  {
    request_id: text().primaryKey().notNull(),
    project_id: integer()
      .$type<ProjectId>()
      .references(() => projects.id, { onDelete: 'set null' }),
    note_id: integer().$type<NoteId>().notNull(),
    source_id: integer().$type<SourceId>().notNull(),
    input_hash: bytes().notNull(),
    duration_ms: integer().$type<bigint>().notNull()
  },
  () => [
    check('source_recording_imports_request_check', sql`length(request_id) > 0`),
    check('source_recording_imports_hash_check', sql`length(input_hash) = 32`),
    check('source_recording_imports_duration_check', sql`duration_ms >= 0`)
  ]
);

/** The shortest WAV a recording import accepts: a header and one silent sample, lasting 0 ms. */
const silence = new Uint8Array(46);

export const sourceRecordingImportsSeeder = defineSeeder(source_recording_imports, {
  references: (reference) => ({
    note: reference.required(notes, { note_id: 'id' }),
    project: reference.optional(projects, { project_id: 'id' }),
    source: reference.required(
      sources,
      { source_id: 'id', project_id: 'project_id' },
      {
        claims: true,
        values: {
          origin: 'recording',
          kind: 'audio',
          mime: 'audio/wav',
          size_bytes: BigInt(silence.length),
          sha256: new Bun.CryptoHasher('sha256').update(silence).digest()
        }
      }
    ),
    blob: reference.required(
      source_blobs,
      { source_id: 'source_id' },
      { values: { bytes: silence } }
    )
  }),
  values: () => ({ input_hash: new Uint8Array(32), duration_ms: 0n })
});
