import { authoredContentSchema, hasTextualContent, selectionReferenceKey } from '@study/contracts';
import { StudyError } from '@study/contracts';
import type {
  Block,
  PageCitation,
  PageTransformContext,
  PageVersionId,
  TransformPublication,
  TransformReport,
  VersionId
} from '@study/contracts';

type Blocks = readonly Block[];

/** Derivative Pages must stay inside the captured passages, assets and target identities. */
export function validatePageTransform(
  context: PageTransformContext,
  publication: TransformPublication,
  editTargetVersionId?: PageVersionId
): void {
  const content = authoredContentSchema.parse(publication.document);

  if (!content.blocks.length || !content.blocks.some((block) => hasTextualContent(block.content)))
    throw new StudyError('invalid_input', 'Generated Page is empty');

  if (
    JSON.stringify({ content, report: publication.report }, (_, value: unknown) =>
      typeof value === 'bigint' ? String(value) : value
    ).length > 100000
  )
    throw new StudyError('invalid_input', 'Generated Page exceeds limits');

  if (!(publication.report as TransformReport | null | undefined))
    throw new StudyError('invalid_input', 'Transform report is required');

  validateBlockAuthorization(context, content.blocks, editTargetVersionId);
  validateReportTargets(content.blocks, publication.report);
  validateCitationScope(context, publication, content.blocks);
}

function validateBlockAuthorization(
  context: PageTransformContext,
  blocks: Blocks,
  editTargetVersionId?: PageVersionId
) {
  const originalIds = new Set(
    context.inputs.flatMap((input) => [
      ...input.excerpts.map((excerpt) => excerpt.blockId),
      ...(input.document?.blocks.map((block) => block.id) ?? [])
    ])
  );
  const editingIds = new Set(
    context.inputs
      .find((input) => input.input.kind === 'page' && input.input.versionId === editTargetVersionId)
      ?.document?.blocks.map((block) => block.id) ?? []
  );
  const assets = new Set(
    authorizedTransformAssets(context).map((asset) => `${asset.sourceId}:${asset.revision}`)
  );

  for (const block of blocks) {
    if (
      (originalIds.has(block.id) && !editingIds.has(block.id)) ||
      block.anchor.type !== 'authored'
    )
      throw new StudyError('invalid_input', 'Derivative blocks require fresh authored identities');

    if (
      block.content.type === 'image' &&
      !assets.has(`${block.content.sourceId}:${block.content.revision}`)
    )
      throw new StudyError('invalid_input', 'Image is outside captured asset authorization');
  }
}

function validateReportTargets(blocks: Blocks, report: TransformReport) {
  const ids = new Set(blocks.map((block) => String(block.id)));

  for (const note of report.notes)
    if (note.blockIds.some((id) => !ids.has(id)))
      throw new StudyError('invalid_input', 'Transform report targets an unavailable block');
}

function validateCitationScope(
  context: PageTransformContext,
  publication: TransformPublication,
  blocks: Blocks
) {
  const markers = new Set(publication.citations.map((citation) => String(citation.marker)));
  const citedText = [
    ...blocks.map((block) => block.text),
    ...publication.report.notes.map((note) => note.explanation)
  ].join('\n');

  if ([...citedText.matchAll(/\[(\d+)\]/g)].some((match) => !markers.has(match[1]!)))
    throw new StudyError('invalid_input', 'Output cites unavailable evidence');

  for (const citation of publication.citations) validateCapturedCitation(context, citation);

  if (context.inputs.length && !publication.citations.length)
    throw new StudyError('invalid_input', 'Page must cite captured passages');
}

/** Whole and block captures authorize structured assets; ranges carry text only. */
export function authorizedTransformAssets(context: PageTransformContext) {
  return context.inputs.flatMap((input) =>
    input.scope.kind === 'ranges'
      ? []
      : (input.document
          ? input.document.blocks.map((block) => block.content)
          : input.excerpts.flatMap((excerpt) => (excerpt.content ? [excerpt.content] : []))
        ).flatMap((content) => (content.type === 'image' ? [content] : []))
  );
}

function assertCapturedMessage(
  context: PageTransformContext,
  citation: PageCitation,
  versionId: VersionId
) {
  if (
    citation.target !== null ||
    citation.anchor.type !== 'authored' ||
    !context.messages.some(
      (message) => message.versionId === versionId && message.text.includes(citation.quote)
    )
  )
    throw new StudyError('invalid_input', 'Citation is outside captured messages');
}

function capturedExcerptMatches(
  excerpt: PageTransformContext['inputs'][number]['excerpts'][number],
  citation: PageCitation,
  range: NonNullable<PageCitation['target']>
) {
  return (
    excerpt.blockId === range.blockId &&
    excerpt.start === range.start &&
    excerpt.end === range.end &&
    excerpt.text.includes(citation.quote) &&
    JSON.stringify(excerpt.anchor) === JSON.stringify(citation.anchor)
  );
}

function validateCapturedCitation(context: PageTransformContext, citation: PageCitation) {
  const reference = citation.input;

  if (reference.kind === 'message') {
    assertCapturedMessage(context, citation, reference.versionId);

    return;
  }

  if (reference.kind === 'source' && reference.snapshotId === null)
    throw new StudyError('invalid_input', 'Citation has no extraction');

  const key =
    reference.kind === 'page'
      ? selectionReferenceKey(reference)
      : selectionReferenceKey({ ...reference, snapshotId: reference.snapshotId! });
  const target = context.inputs.find((input) => selectionReferenceKey(input.input) === key);
  const range = citation.target;

  if (
    !range ||
    !target ||
    !target.excerpts.some((excerpt) => capturedExcerptMatches(excerpt, citation, range))
  )
    throw new StudyError('invalid_input', 'Citation is outside captured passages');
}
