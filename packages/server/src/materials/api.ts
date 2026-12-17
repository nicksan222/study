export type { AttachMaterialInput, CreateMaterialInput } from './dto/create-material.dto.ts';
export type { RequestMaterialDeletion } from './dto/delete-material.dto.ts';
export type { MaterialCountInput } from './dto/get-material.dto.ts';
export { requestHistoryPruneSchema } from './dto/prune-history.dto.ts';
export type { RequestHistoryPrune } from './dto/prune-history.dto.ts';
export { materialGenerationInputSchema } from './dto/request-material-generation.dto.ts';
export type { MaterialGenerationInput } from './dto/request-material-generation.dto.ts';
export type { WrittenExamInput } from './dto/take-written-exam.dto.ts';
export type { MatchingPairs } from './entities/matching-pair.entity.ts';
export {
  isTextQuestionKind,
  materialContentInputSchema,
  materialFlashcardsContentInputSchema,
  materialQuizContentInputSchema
} from './entities/material-content.entity.ts';
export type {
  MaterialContentInput,
  MaterialQuestionInput
} from './entities/material-content.entity.ts';
export {
  materialDeletionPreviewSchema,
  materialDeletionSchema
} from './entities/material-deletion.entity.ts';
export type {
  MaterialDeletion,
  MaterialDeletionPreview
} from './entities/material-deletion.entity.ts';
export {
  materialGenerationKindSchema,
  materialGenerationPayloadSchema,
  materialGenerationPublicationSchema,
  materialGenerationSchema,
  materialGenerationSnapshotSchema,
  titledQuizGenerationOutputSchema
} from './entities/material-generation.entity.ts';
export type {
  MaterialGeneration,
  MaterialGenerationSnapshot
} from './entities/material-generation.entity.ts';
export {
  historyPreviewSchema,
  historyPruneSchema,
  historyScopeSchema,
  historyVersionIdsSchema
} from './entities/material-history.entity.ts';
export type { HistoryPreview, HistoryPrune } from './entities/material-history.entity.ts';
export type { MaterialCitationPage } from './entities/material-page.entity.ts';
export {
  materialDetailSchema,
  materialSummarySchema,
  materialVersionDetailSchema,
  materialVersionSummarySchema
} from './entities/material.entity.ts';
export type {
  MaterialDetailDto,
  MaterialKind,
  MaterialSummaryDto,
  MaterialVersionDetailDto
} from './entities/material.entity.ts';
export {
  writtenExamAgentInputSchema,
  writtenExamAgentOutputSchema,
  writtenExamAnswerLimit,
  writtenExamTopicLimit
} from './entities/written-exam.entity.ts';
export type { WrittenExamResult } from './entities/written-exam.entity.ts';
export {
  materialGenerationPlanInputSchema,
  materialGenerationPlanSchema,
  materialNoveltyReviewInputSchema,
  materialNoveltyReviewSchema
} from './generation/dto/material-generation-model.dto.ts';
export type {
  MaterialGenerationHistory,
  MaterialGenerationPlan,
  MaterialNoveltyReview
} from './generation/dto/material-generation-model.dto.ts';
export { materialStudyNotesSchema } from './generation/dto/material-study-notes.dto.ts';
export { materialsContract } from './materials.contract.ts';
