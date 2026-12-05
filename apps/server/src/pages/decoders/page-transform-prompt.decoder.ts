import type { PageVersionId } from '../../api/ids.ts';
import type { PageTransformContext, TransformSnapshot } from '../entities/page-transform.entity.ts';
import * as featureErrors from '../errors.ts';
import { authorizedTransformAssets } from '../transforms/decoders/page-transform.decoder.ts';

// Bound the entire serialized captured request, including rich content and metadata.
const maxPromptBytes = 256_000;

function inputRole(
  versionId: PageVersionId | undefined,
  editTargetVersionId: PageVersionId | undefined
) {
  if (editTargetVersionId === undefined) return 'source';

  return versionId === editTargetVersionId ? 'editable_target' : 'supporting_evidence';
}

/** Encodes the exact captured target and the role of every captured input. */
export function pageTransformPrompt(request: TransformSnapshot, context: PageTransformContext) {
  const editTargetVersionId = request.editTargetVersionId;
  const editTarget = context.inputs.find(
    (target) => target.input.kind === 'page' && target.input.versionId === editTargetVersionId
  );

  if (
    editTargetVersionId !== undefined &&
    (!editTarget?.document || editTarget.scope.kind !== 'document')
  )
    throw featureErrors.invalidInput('Exact editable target is unavailable');

  const captured = {
    editTarget: editTarget
      ? {
          input: editTarget.input,
          snapshotId: editTarget.snapshotId,
          pageId: editTarget.pageId,
          document: editTarget.document
        }
      : undefined,
    title: request.title,
    operations: request.operations,
    instruction: context.instruction,
    preferences: context.preferences,
    assets: authorizedTransformAssets(context),
    messages: context.messages,
    excludedMessages: context.excludedMessages,
    inputs: context.inputs.map((target) => ({
      role: inputRole(
        target.input.kind === 'page' ? target.input.versionId : undefined,
        editTargetVersionId
      ),
      input: target.input,
      name: target.name,
      excerpts: target.excerpts
    }))
  };

  const prompt = JSON.stringify(captured, (_, value: unknown) =>
    typeof value === 'bigint' ? String(value) : value
  );

  if (new TextEncoder().encode(prompt).byteLength > maxPromptBytes) throw featureErrors.notEnough();

  return { editTarget, prompt };
}
