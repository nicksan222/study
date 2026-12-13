import { expect, test } from 'vite-plus/test';

import {
  cards,
  expectCandidate,
  expectModelPrompts,
  expectReview,
  generation,
  open,
  settle
} from '../../../test/testing/material-generation.ts';
import { materialRepairFeedback } from '../decoders/generation-novelty.decoder.ts';

test('repairs a candidate the novelty review rejects', async () => {
  const opened = await open();
  const { app, materials, request } = opened;
  const repeated = cards('Name the result of mitosis');
  const fresh = cards('Why are mitotic nuclei identical?');
  const duplicates = [{ index: 0, reason: 'history_duplicate' as const }];

  expectCandidate(opened, repeated);
  expectReview(opened, repeated, duplicates);
  expectCandidate(opened, fresh, {
    planned: false,
    feedback: materialRepairFeedback(repeated, [], { duplicates })
  });
  expectReview(opened, fresh);

  await settle(app);
  const settled = await generation(materials, request);

  expect((await materials.version({ id: settled.resultVersionId! })).content).toMatchObject(fresh);
  expectModelPrompts(opened);
});

test('fails as not enough when every candidate repeats prior exercises', async () => {
  const opened = await open();
  const { app, materials, request } = opened;
  const repeated = cards('Name the result of mitosis');
  const duplicates = [{ index: 0, reason: 'history_duplicate' as const }];

  expectCandidate(opened, repeated);
  expectReview(opened, repeated, duplicates);
  expectCandidate(opened, repeated, {
    planned: false,
    feedback: materialRepairFeedback(repeated, [], { duplicates })
  });
  expectReview(opened, repeated, duplicates);

  expect(await settle(app)).toMatchObject([{ status: 'rejected' }]);
  expect(await generation(materials, request)).toMatchObject({
    errorKind: 'not_enough',
    resultVersionId: null
  });
  expectModelPrompts(opened);
});
