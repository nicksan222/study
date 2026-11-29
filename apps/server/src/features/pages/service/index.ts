/** @file Composes Pages operations and binds its store queries. */

import { defineService, useStore } from '@study/server';

import {
  PageAnnotationHistoryStore,
  PageAnnotationsStore
} from '#server/features/pages/store/annotations';
import {
  PageComparisonsStore,
  PageDeletionStore,
  PageExportsStore,
  PageHistoryStore,
  PageProposalsStore,
  PageVersionsStore,
  PagesStore
} from '#server/features/pages/store/index';
import { PageMergesStore } from '#server/features/pages/store/merges';
import { PageTransformsStore } from '#server/features/pages/store/transforms';

import { applyProposal } from './apply-proposal.ts';
import { archive } from './archive.ts';
import { assessCitation } from './assess-citation.ts';
import { assessments } from './assessments.ts';
import { attachProject } from './attach-project.ts';
import { attach } from './attach.ts';
import { cancelTransform } from './cancel-transform.ts';
import { compareProposal } from './compare-proposal.ts';
import { copySource } from './copy-source.ts';
import { createAnnotation } from './create-annotation.ts';
import { createGenerated } from './create-generated.ts';
import { create } from './create.ts';
import { deletePage } from './delete.ts';
import { detachProject } from './detach-project.ts';
import { detach } from './detach.ts';
import { exportFile } from './export-file.ts';
import { failTransform } from './fail-transform.ts';
import { keepProposal } from './keep-proposal.ts';
import { mergeContext } from './merge-context.ts';
import { merge } from './merge.ts';
import { listMerges } from './merges.ts';
import { publishMerge } from './publish-merge.ts';
import { restore } from './restore.ts';
import { retireHistory } from './retire-history.ts';
import { retryMerge } from './retry-merge.ts';
import { reviseAnnotation } from './revise-annotation.ts';
import { saveInNote } from './save-in-note.ts';
import { save } from './save.ts';
import { updateMetadata } from './update-metadata.ts';

export const Pages = defineService('study/Pages', function* () {
  const { page, pages, count } = yield* useStore(PagesStore);
  const { version, versions } = yield* useStore(PageVersionsStore);
  const { comparison } = yield* useStore(PageComparisonsStore);
  const { exportVersion } = yield* useStore(PageExportsStore);
  const { annotation, annotations } = yield* useStore(PageAnnotationsStore);
  const { annotationHistory } = yield* useStore(PageAnnotationHistoryStore);
  const { proposal } = yield* useStore(PageProposalsStore);
  const { transform } = yield* useStore(PageTransformsStore);
  const { merges } = yield* useStore(PageMergesStore);
  const { previewHistory } = yield* useStore(PageHistoryStore);
  const { previewDeletion } = yield* useStore(PageDeletionStore);

  return {
    page,
    version,
    compare: comparison,
    count,
    pages,
    versions,
    exportVersion,
    exportFile,
    assessCitation,
    assessments,
    annotations,
    annotation,
    annotationHistory,
    createAnnotation,
    reviseAnnotation,
    updateMetadata,
    create,
    saveInNote,
    save,
    restore,
    copySource,
    archive,
    attachProject,
    detachProject,
    attach,
    detach,
    proposal,
    compareProposal,
    applyProposal,
    keepProposal,
    merges: listMerges.bind(undefined, merges),
    merge,
    mergeContext,
    publishMerge,
    retryMerge,
    transform,
    cancelTransform,
    failTransform,
    createGenerated,
    previewHistory,
    previewDeletion,
    retireHistory,
    delete: deletePage
  };
});
