import type { SourceId } from '@study/contracts';
import { downloadFile } from '@study/ui';

import { rpc } from '#client/lib/api/rpc.ts';

import { usePromiseAction } from '../note-workspace/promise-action';

export function useSourceExport(sourceId: SourceId, revision?: bigint) {
  return usePromiseAction(async () => {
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
