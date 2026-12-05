import type { SourceId } from '@study/server/api';
import { downloadFile } from '@study/ui';
import { useMutation } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';

export function useSourceExport(sourceId: SourceId, revision?: bigint) {
  return useMutation({
    mutationFn: async () => {
      const original =
        revision !== undefined
          ? await orpc.sources.exportRevision.call({ sourceId, revision })
          : await orpc.sources.sourceExport.call({ id: sourceId }).then((value) => ({
              name: value.source.name,
              mime: value.source.mime,
              bytes: value.bytes
            }));

      downloadFile(
        original.name,
        new Blob([new Uint8Array(original.bytes)], { type: original.mime })
      );
    }
  });
}
