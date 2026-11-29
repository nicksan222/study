/** @file Retains an imported recording within its publication guard. */

import type { NoteId, ProjectId } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { publicationTransaction } from '@study/server';
import { Option } from 'effect';

import { SourceStore } from '#server/features/sources/store/index';
import { RecordingImportStore } from '#server/features/sources/store/recording';

import { requested } from './processing-events.ts';

export function importRecording(input: {
  requestId: string;

  projectId: ProjectId | null;

  noteId: NoteId;

  name: string;

  bytes: Uint8Array;

  durationMs: number;
}) {
  return publicationTransaction((tx) => {
    const imports = tx.store(RecordingImportStore);

    const hash = imports.validateRecordingImport(input);

    const receipt = imports.findRecordingImport(input.requestId);

    if (Option.isSome(receipt)) {
      if (!Buffer.from(receipt.value.hash).equals(Buffer.from(hash)))
        throw new StudyError('invalid_input', 'recording request differs from its receipt');

      const source = tx.store(SourceStore).findSource(receipt.value.sourceId);

      if (Option.isNone(source))
        throw new StudyError('invalid_input', 'recording source was deleted');

      return source.value;
    }

    const source = tx.store(SourceStore).createSource({
      ...input,
      kind: 'audio',
      mime: 'audio/wav',
      origin: 'recording',
      uri: null
    });

    imports.saveRecordingImport({ ...input, sourceId: source.id, hash });

    requested(tx, source.id, 1, input.requestId, input.requestId);

    return source;
  });
}
