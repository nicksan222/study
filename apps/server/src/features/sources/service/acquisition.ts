/** @file Owns acquisition within this feature. */

import type { NoteId, ProjectId, SourceId } from '@study/contracts';
import { StudyError, sniff } from '@study/contracts';
import { atomic, publicationAtomic, validateLink } from '@study/server';
import type { Transaction } from '@study/server';
import { Option } from 'effect';

import { SourceStore } from '#server/features/sources/store/index';
import { RecordingImportStore } from '#server/features/sources/store/recording';

import { requested } from './processing-events.ts';

type SourceUpload = { name: string; bytes: Uint8Array; projectId: ProjectId | null };

export function createUploadedSource(
  tx: Transaction,
  input: SourceUpload,
  origin: 'attachment' | 'import'
) {
  const requestId = crypto.randomUUID();
  const detected = sniff(input.name, input.bytes);
  const source = tx
    .store(SourceStore)
    .createSource({ ...input, ...detected, origin, uri: null, requestId });

  requested(tx, source.id, 1, requestId);

  return source;
}

export function sourceAcquisitionOperations() {
  return {
    createSource: atomic((tx, input: SourceUpload) =>
      createUploadedSource(tx, input, 'attachment')
    ),
    addLink: atomic((tx, input: { url: string; projectId: ProjectId | null; name?: string }) => {
      const uri = validateLink(input.url);

      const requestId = crypto.randomUUID();

      const source = tx.store(SourceStore).createSource({
        name: input.name ?? uri,
        bytes: new TextEncoder().encode(uri),
        kind: 'link',
        mime: 'text/uri-list',
        origin: 'web',
        projectId: input.projectId,
        uri,
        requestId
      });

      requested(tx, source.id, 1, requestId);

      return source;
    }),
    importRecording: publicationAtomic(
      (
        tx,
        input: {
          requestId: string;

          projectId: ProjectId | null;

          noteId: NoteId;

          name: string;

          bytes: Uint8Array;

          durationMs: number;
        }
      ) => {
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
      }
    ),
    replaceSource: atomic(
      (
        tx,
        input: {
          id: SourceId;

          expectedRevision: number;

          name: string;

          bytes: Uint8Array;
        }
      ) => {
        const requestId = crypto.randomUUID();

        const detected = sniff(input.name.trim(), input.bytes);

        const result = tx
          .store(SourceStore)
          .replaceSourceInput({ ...input, ...detected, requestId });

        requested(tx, input.id, result.revision, requestId);

        return result;
      }
    )
  };
}
