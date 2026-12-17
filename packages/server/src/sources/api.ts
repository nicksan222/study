export { noteSourcesInputSchema } from './dto/list-note-sources.dto.ts';
export type { SourceHistoryRetire } from './dto/retire-source-history.dto.ts';
export { visionTranscriptionOutputSchema } from './dto/vision-transcription.dto.ts';
export { conversionStrategyIdSchema } from './entities/conversion-strategy.entity.ts';
export type { ConversionStrategy } from './entities/conversion-strategy.entity.ts';
export {
  anchorSchema,
  blockContentOf,
  blockContentSchema,
  blockIdSchema,
  blockKinds,
  blockSchema,
  canonicalText,
  documentSchema,
  hasTextualContent
} from './entities/document.entity.ts';
export type {
  Anchor,
  Block,
  BlockContent,
  BlockId,
  Document,
  Inline
} from './entities/document.entity.ts';
export { exactExtractionSchema, revisionExportSchema } from './entities/extraction.entity.ts';
export type { ExactExtraction } from './entities/extraction.entity.ts';
export type { ImportCapability } from './entities/import-capability.entity.ts';
export type { NoteSource } from './entities/note-source.entity.ts';
export type { SourceHistoryPreview } from './entities/source-history.entity.ts';
export type { SourcePreview } from './entities/source-preview.entity.ts';
export type { SourceProcessingJob } from './entities/source-processing.entity.ts';
export { sourceSchema } from './entities/source.entity.ts';
export type { Source } from './entities/source.entity.ts';
export { sourcesContract } from './sources.contract.ts';
export { citedMarkers, renumberCitations, validateCitations } from './support/citations.shared.ts';
export {
  createBlock,
  decodeBlockContent,
  encodeBlockContent,
  plainBlock,
  validBlockTextRange
} from './support/document.shared.ts';
export { isDelimitedSource } from './support/preview.shared.ts';
export {
  MAX_SOURCE_BYTES,
  sniff,
  sourceKindSchema,
  uploadedSourceOrigins
} from './support/sniff.shared.ts';
export type { SourceKind, SourceOrigin } from './support/sniff.shared.ts';
