/** @file Exposes authored Page procedures through public services and native Effect RPC. */

import { PagesRpc, StudyError } from '@study/contracts';
import { defineRpc, optional } from '@study/server';

import { Notes } from '#server/features/notes/index';
import { Pages } from '#server/features/pages/service/index';

function requireNotes<N>(notes: N | undefined): N {
  if (!notes) throw new StudyError('unsupported', 'Note service is unavailable');

  return notes;
}

export const PagesRpcLive = defineRpc(
  PagesRpc,
  { pages: Pages, notes: optional(Notes) },
  ({ pages, notes }, waiting) => ({
    'pages.generateStudyNotes': waiting(async ({ notes }, input) =>
      requireNotes(notes).generateStudyNotes(input)
    ),
    'pages.requestTransform': waiting(async ({ notes }, input) =>
      requireNotes(notes).requestPageTransform(input)
    ),
    'pages.retryTransform': waiting(async ({ pages, notes }, input) => {
      const request = await pages.transform(input);

      if (request.merge || request.studyNotes) return pages.retryMerge(input);

      return requireNotes(notes).retryPageTransform(input);
    }),
    'pages.applyProposal': (input) =>
      notes ? notes.applyPageProposal(input) : pages.applyProposal(input),
    'pages.keepProposal': (input) =>
      notes ? notes.keepPageProposal(input) : pages.keepProposal(input)
  })
);
