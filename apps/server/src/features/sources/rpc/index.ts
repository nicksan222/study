/** @file Binds the source RPC contract to source service operations and export queries. */

import { SourcesRpc } from '@study/contracts';
import { defineRpc } from '@study/server';

import { Sources } from '#server/features/sources/service/index';

export const SourcesRpcLive = defineRpc(SourcesRpc, { sources: Sources }, ({ sources }) => ({
  'sources.preview': ({ id }) => sources.previewSource(id),
  'sources.sourceExport': ({ id }) => sources.sourceExport(id),
  'sources.source': ({ id }) => sources.source(id),
  'sources.findSource': ({ id }) => sources.findSource(id),
  'sources.sourceProcessing': ({ id }) => sources.sourceProcessingJob(id)
}));
