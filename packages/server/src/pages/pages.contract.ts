import { z } from 'zod';

import { contentCountInputSchema } from '../api/content-count.ts';
import { allDependencies, mutation, query } from '../api/protocol.ts';
import {
  applyProposalSchema,
  keepProposalSchema,
  proposalKeySchema
} from './dto/apply-proposal.dto.ts';
import { createSchema, sourceCopySchema } from './dto/create-page.dto.ts';
import { listSchema, mergesInputSchema, versionsSchema } from './dto/list-pages.dto.ts';
import {
  archiveSchema,
  linkSchema,
  metadataSchema,
  pageKeySchema,
  versionKeySchema
} from './dto/page-inputs.dto.ts';
import { deleteSchema, historySchema, retireSchema } from './dto/retire-page-history.dto.ts';
import { restoreSchema, saveSchema } from './dto/save-page.dto.ts';
import {
  mergeRequestSchema,
  retryTransformSchema,
  studyNotesRequestSchema,
  transformKeySchema,
  transformRequestSchema
} from './dto/transform-page.dto.ts';
import { editOutcomeSchema } from './entities/page-edit.entity.ts';
import { proposalOutcomeSchema, proposalSchema } from './entities/page-proposal.entity.ts';
import { retirementPreviewSchema } from './entities/page-retirement.entity.ts';
import { transformSnapshotSchema } from './entities/page-transform.entity.ts';
import {
  detailSchema,
  pageListSchema,
  versionPageSchema,
  versionSchema
} from './entities/page.entity.ts';

const reads = { dependencies: allDependencies, refresh: 'database' } as const;

const writes = { changes: ['pages'] } as const;

export const pagesContract = {
  count: query(contentCountInputSchema, z.bigint(), reads),
  merges: query(mergesInputSchema, z.array(transformSnapshotSchema), reads),
  merge: mutation(mergeRequestSchema, transformSnapshotSchema, writes),
  generateStudyNotes: mutation(studyNotesRequestSchema, transformSnapshotSchema, writes),
  requestTransform: mutation(transformRequestSchema, transformSnapshotSchema, writes),
  transform: query(transformKeySchema, transformSnapshotSchema, reads),
  cancelTransform: mutation(transformKeySchema, transformSnapshotSchema, writes),
  retryTransform: mutation(retryTransformSchema, transformSnapshotSchema, writes),
  updateMetadata: mutation(metadataSchema, detailSchema, writes),
  proposal: query(proposalKeySchema, proposalSchema, reads),
  applyProposal: mutation(applyProposalSchema, proposalOutcomeSchema, writes),
  keepProposal: mutation(keepProposalSchema, proposalOutcomeSchema, writes),
  create: mutation(createSchema, detailSchema, writes),
  get: query(pageKeySchema, detailSchema, reads),
  list: query(listSchema, pageListSchema, reads),
  version: query(versionKeySchema, versionSchema, reads),
  versions: query(versionsSchema, versionPageSchema, reads),
  save: mutation(saveSchema, editOutcomeSchema, writes),
  restore: mutation(restoreSchema, editOutcomeSchema, writes),
  copySource: mutation(sourceCopySchema, detailSchema, writes),
  archive: mutation(archiveSchema, detailSchema, writes),
  attach: mutation(linkSchema, z.void(), writes),
  previewHistory: query(historySchema, retirementPreviewSchema, reads),
  retireHistory: mutation(retireSchema, retirementPreviewSchema, writes),
  previewDeletion: query(pageKeySchema, retirementPreviewSchema, reads),
  delete: mutation(deleteSchema, z.void(), writes)
};
