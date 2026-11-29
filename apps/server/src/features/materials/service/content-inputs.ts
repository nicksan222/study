/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Resolves exact readable evidence through its public source and Page owners.        │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Resolves exact readable evidence through its public source and Page owners.            │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Feature policy coordinates public services and private stores within caller-owned        │
 * │ transactions.                                                                            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { StudyError } from '@study/contracts';
import type { ProjectId } from '@study/contracts';
import { resolvedContentInputSchema } from '@study/contracts';
import type { ContentInput } from '@study/contracts';
import type { learningCitationSchema } from '@study/contracts';
import { validBlockTextRange } from '@study/contracts';
import { hasTextualContent } from '@study/contracts';
import type { Transaction } from '@study/server';
import { Schema } from 'effect';

import { studyEvidenceInTransaction } from '#server/features/notes/index';
import { versionInTransaction, pageInTransaction } from '#server/features/pages/index';
import {
  belongsToProjectInTransaction,
  extractionInTransaction
} from '#server/features/sources/index';

/** Learning consumes canonical exact content only through each public owner. */
export function readContentInput(
  tx: Transaction,
  input: ContentInput,
  projectId?: ProjectId,
  allowArchived = false
) {
  if (input.kind === 'source') {
    if (projectId !== undefined && !belongsToProjectInTransaction(tx, input.sourceId, projectId))
      throw new StudyError('invalid_input', 'Source is outside the requested project');

    const exact = extractionInTransaction(tx, input);

    return Schema.decodeUnknownSync(resolvedContentInputSchema)({ input, ...exact });
  }

  if (input.kind === 'note')
    return Schema.decodeUnknownSync(resolvedContentInputSchema)(
      studyEvidenceInTransaction(tx, input, projectId)
    );

  const version = versionInTransaction(tx, input.versionId);
  const page = pageInTransaction(tx, { id: version.pageId });

  if (version.status !== 'published' || (!allowArchived && page.archivedAt !== null))
    throw new StudyError('invalid_input', 'Learning requires a published authored version');

  if (projectId !== undefined && !page.projectIds.includes(projectId))
    throw new StudyError('invalid_input', 'Page is outside the requested project');

  return Schema.decodeUnknownSync(resolvedContentInputSchema)({
    input,
    ...version,
    name: page.title
  });
}

export function assertContentInputs(
  tx: Transaction,
  inputs: readonly ContentInput[],
  projectId?: ProjectId,
  textual = false
) {
  return inputs.map((input) => {
    const exact = readContentInput(tx, input, projectId);

    if (textual && !exact.document.blocks.some((block) => hasTextualContent(block.content)))
      throw new StudyError('invalid_input', 'Learning requires captured textual evidence');

    return exact;
  });
}

/** A caller may cite only an anchored passage from the retained exact owner. */
export function assertContentCitation(
  tx: Transaction,
  citation: typeof learningCitationSchema.Type,
  allowArchived = false
) {
  const { document } = readContentInput(tx, citation.input, undefined, allowArchived);
  const block = document.blocks.find(
    (block) =>
      Bun.deepEquals(block.anchor, citation.anchor, true) &&
      (citation.target === undefined || block.id === citation.target.blockId) &&
      block.text.includes(citation.quote)
  );

  if (!block || !block.text.includes(citation.quote))
    throw new StudyError('invalid_input', 'Citation does not match its exact source block');

  const range = citation.target;

  if (
    range &&
    (range.blockId !== block.id ||
      !validBlockTextRange(document, range) ||
      !block.text.slice(range.start, range.end).includes(citation.quote))
  )
    throw new StudyError('invalid_input', 'Citation does not match its exact source passage');
}
