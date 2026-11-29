/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exposes authored Page procedures through public services and native Effect         │
 * │ RPC.                                                                                     │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exposes authored Page procedures through public services and native Effect RPC.        │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ RPC forwards to public services; persistence and domain policy remain with feature       │
 * │ owners.                                                                                  │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { PagesRpc } from '@study/contracts';
import { defineRpc } from '@study/server';
import { Effect } from 'effect';

import { Notes } from '#server/features/notes/index';
import { selectApplyProposal } from '#server/features/pages/service/apply-proposal';
import { Pages } from '#server/features/pages/service/index';
import { selectKeepProposal } from '#server/features/pages/service/keep-proposal';
import { selectGenerateStudyNotes } from '#server/features/pages/service/request-study-notes';
import { selectRequestTransform } from '#server/features/pages/service/request-transform';
import { selectRetryTransform } from '#server/features/pages/service/retry-transform';

export const PagesRpcLive = defineRpc(
  PagesRpc,
  { pages: Pages, notes: Effect.serviceOption(Notes) },
  ({ pages, notes }) => ({
    'pages.merges': pages.merges,
    'pages.merge': pages.merge,
    'pages.generateStudyNotes': selectGenerateStudyNotes(notes),
    'pages.requestTransform': selectRequestTransform(notes),
    'pages.transform': pages.transform,
    'pages.cancelTransform': pages.cancelTransform,
    'pages.retryTransform': selectRetryTransform(pages, notes),
    'pages.updateMetadata': pages.updateMetadata,
    'pages.compareProposal': pages.compareProposal,
    'pages.proposal': pages.proposal,
    'pages.applyProposal': selectApplyProposal(notes, pages.applyProposal),
    'pages.keepProposal': selectKeepProposal(notes, pages.keepProposal),
    'pages.assessCitation': pages.assessCitation,
    'pages.assessments': pages.assessments,
    'pages.annotations': pages.annotations,
    'pages.annotation': pages.annotation,
    'pages.annotationHistory': pages.annotationHistory,
    'pages.createAnnotation': pages.createAnnotation,
    'pages.reviseAnnotation': pages.reviseAnnotation,
    'pages.create': pages.create,
    'pages.page': pages.page,
    'pages.pages': pages.pages,
    'pages.count': pages.count,
    'pages.version': pages.version,
    'pages.versions': pages.versions,
    'pages.save': pages.save,
    'pages.restore': pages.restore,
    'pages.compare': pages.compare,
    'pages.copySource': pages.copySource,
    'pages.archive': pages.archive,
    'pages.attachProject': pages.attachProject,
    'pages.detachProject': pages.detachProject,
    'pages.attach': pages.attach,
    'pages.detach': pages.detach,
    'pages.exportFile': pages.exportFile,
    'pages.exportVersion': pages.exportVersion,
    'pages.previewHistory': pages.previewHistory,
    'pages.retireHistory': pages.retireHistory,
    'pages.previewDeletion': pages.previewDeletion,
    'pages.delete': pages.delete
  })
);
