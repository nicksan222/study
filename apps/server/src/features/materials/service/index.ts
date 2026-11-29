/** @file Composes materials application operations behind the feature boundary. */

import { defineService, useStore } from '@study/server';

import {
  MaterialCitationsStore,
  MaterialsStore,
  MaterialVersionsStore
} from '#server/features/materials/store/index';

import { activeMaterialGenerations } from './active-material-generations.ts';
import { archive } from './archive.ts';
import { attach } from './attach.ts';
import { cancelMaterialGeneration } from './cancel-material-generation.ts';
import { closeGenerationScope } from './close-generation-scope.ts';
import { contentInput } from './content-input.ts';
import { createVersion } from './create-version.ts';
import { create } from './create.ts';
import { deleteDraft } from './delete-draft.ts';
import { deletion } from './deletion.ts';
import { detach } from './detach.ts';
import { exportMaterialVersion } from './export.ts';
import { failMaterialDeletion } from './fail-material-deletion.ts';
import { failMaterialHistory } from './fail-material-history.ts';
import { finishMaterialDeletion } from './finish-material-deletion.ts';
import { finishMaterialHistory } from './finish-material-history.ts';
import { historyPrune } from './history-prune.ts';
import { materialDeletionExecutions } from './material-deletion-executions.ts';
import { materialGenerationHistory } from './material-generation-history.ts';
import { materialGeneration } from './material-generation.ts';
import { materialHistoryExecutions } from './material-history-executions.ts';
import { notifyMaterialGenerationFailed } from './notify-material-generation-failed.ts';
import { openGenerationScope } from './open-generation-scope.ts';
import { makePendingExamTurn } from './pending-exam-turn.ts';
import { previewDeletion } from './preview-deletion.ts';
import { previewHistoryPrune } from './preview-history-prune.ts';
import { publishMaterialGeneration } from './publish-material-generation.ts';
import { publishVersion } from './publish-version.ts';
import { rename } from './rename.ts';
import { reorder } from './reorder.ts';
import { replaceDraft } from './replace-draft.ts';
import { requestDeletion } from './request-deletion.ts';
import { requestHistoryPrune } from './request-history-prune.ts';
import { requestMaterialGenerationAttemptOnce } from './request-material-generation-attempt-once.ts';
import { requestMaterialGenerationOnce } from './request-material-generation-once.ts';
import { requestMaterialGeneration } from './request-material-generation.ts';
import { retryDeletion } from './retry-deletion.ts';
import { retryHistoryPrune } from './retry-history-prune.ts';
import { retryMaterialGenerationOnce } from './retry-material-generation-once.ts';
import { setCitations } from './set-citations.ts';
import { unarchive } from './unarchive.ts';
import { updateDescription } from './update-description.ts';
import type { PendingExamTurns } from './written-exam-turns.ts';
import { makeWrittenExam } from './written-exam.ts';

function* makeMaterials() {
  const { material, findMaterial, materials, count } = yield* useStore(MaterialsStore);
  const { materialVersion, findMaterialVersion, materialVersions } =
    yield* useStore(MaterialVersionsStore);
  const { citations } = yield* useStore(MaterialCitationsStore);
  const pendingExamTurns: PendingExamTurns = new Map();

  return {
    material,
    findMaterial,
    materials,
    count,
    materialVersion,
    findMaterialVersion,
    materialVersions,
    citations,
    contentInput,
    publishVersion,
    previewDeletion,
    deletion,
    requestDeletion,
    retryDeletion,
    materialDeletionExecutions,
    finishMaterialDeletion,
    failMaterialDeletion,
    previewHistoryPrune,
    historyPrune,
    requestHistoryPrune,
    retryHistoryPrune,
    materialHistoryExecutions,
    finishMaterialHistory,
    failMaterialHistory,
    materialGenerationHistory,
    openGenerationScope,
    closeGenerationScope,
    activeMaterialGenerations,
    materialGeneration,
    cancelMaterialGeneration,
    publishMaterialGeneration,
    retryMaterialGenerationOnce,
    notifyMaterialGenerationFailed,
    requestMaterialGeneration,
    requestMaterialGenerationAttemptOnce,
    requestMaterialGenerationOnce,
    pendingExamTurn: makePendingExamTurn(pendingExamTurns),
    writtenExam: makeWrittenExam(pendingExamTurns),
    create,
    createVersion,
    deleteDraft,
    replaceDraft,
    archive,
    unarchive,
    updateDescription,
    rename,
    attach,
    detach,
    reorder,
    setCitations,
    exportMaterialVersion
  };
}

export const Materials = defineService('study/Materials', makeMaterials);
