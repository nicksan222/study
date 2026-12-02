import type { SourceId } from '@study/contracts';
import { rpc } from '@study/contracts/react';
import { downloadFile } from '@study/ui';

import { usePromiseMutation } from '#client/lib/study-client/promise-mutation.ts';

export function useSourceExport(sourceId: SourceId, revision?: bigint) {
  return usePromiseMutation(async () => {
    const original =
      revision !== undefined
        ? await rpc.sources.exportRevision.read({ sourceId, revision })
        : await rpc.sources.sourceExport.read({ id: sourceId }).then((value) => ({
            name: value.source.name,
            mime: value.source.mime,
            bytes: value.bytes
          }));

    downloadFile(
      original.name,
      new Blob([new Uint8Array(original.bytes)], { type: original.mime })
    );
  });
}
