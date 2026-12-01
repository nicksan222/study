/** @file Reads a CSV or TSV original within the table preview budget. */

import { isDelimitedSource } from '@study/contracts';
import type { SourceId, SourcePreview } from '@study/contracts';
import { atomic } from '@study/server';

import { delimitedPreview } from '#server/features/sources/decoders/attachment-preview';
import { SourceExportStore, SourceStore } from '#server/features/sources/store/index';

const maxPreviewBytes = 2n * 1024n * 1024n;

export const previewSource = atomic((tx, id: SourceId): SourcePreview => {
  const source = tx.store(SourceStore).source(id);

  if (!isDelimitedSource(source)) return { kind: 'unavailable', reason: 'unsupported' };

  if (source.sizeBytes > maxPreviewBytes) return { kind: 'unavailable', reason: 'size' };

  const { bytes } = tx.store(SourceExportStore).sourceExport(id);

  return delimitedPreview(bytes, source.mime);
});
