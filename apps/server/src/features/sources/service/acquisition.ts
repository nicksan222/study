/** @file Owns acquisition within this feature. */

import type { ProjectId, SourceId } from '@study/contracts';
import { StudyError, sniff } from '@study/contracts';
import { atomic, publicationAtomic, validateLink } from '@study/server';
import type { Transaction } from '@study/server';

import { SourcesStore } from '#server/features/sources/store/index';
import type { RecordingImport } from '#server/features/sources/store/recording';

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
    .store(SourcesStore)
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

      const source = tx.store(SourcesStore).createSource({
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
    importRecording: publicationAtomic((tx, input: RecordingImport) => {
      const store = tx.store(SourcesStore);

      const hash = store.validateRecordingImport(input);

      const receipt = store.findRecordingImport(input.requestId);

      if (receipt) {
        if (!Buffer.from(receipt.hash).equals(Buffer.from(hash)))
          throw new StudyError('invalid_input', 'recording request differs from its receipt');

        const source = store.findSource(receipt.sourceId);

        if (!source) throw new StudyError('invalid_input', 'recording source was deleted');

        return source;
      }

      const source = store.createSource({
        ...input,
        kind: 'audio',
        mime: 'audio/wav',
        origin: 'recording',
        uri: null
      });

      store.saveRecordingImport({ ...input, sourceId: source.id, hash });

      requested(tx, source.id, 1, input.requestId, input.requestId);

      return source;
    }),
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
          .store(SourcesStore)
          .replaceSourceInput({ ...input, ...detected, requestId });

        requested(tx, input.id, result.revision, requestId);

        return result;
      }
    )
  };
}
