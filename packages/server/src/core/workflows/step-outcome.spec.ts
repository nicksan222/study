import { Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';
import { onTestFinished, expect, test } from 'vite-plus/test';

import { StudyError } from '#api/errors';
import { removeDatabase, temporaryDatabase } from '#test/database-files';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../../test/testing/workflow-testing.module.ts';
import { exhausted, outcome } from './step-outcome.ts';
import { WorkflowControlService } from './workflow-control.service.ts';

const failures = {
  limit: new StudyError('rate_limited', 'Limit reached'),
  'full queue': new StudyError('rate_limited', 'Queue is full', { resource: 'ai_capacity' }),
  silence: new StudyError('transient', 'No answer'),
  crash: new Error('Socket closed')
};

@Workflow('testing.exhausted')
class ExhaustedWorkflow {
  async run(ctx: WorkflowContext, input: { readonly failure: keyof typeof failures }) {
    return ctx
      .step('generate', () => outcome(() => Promise.reject(failures[input.failure])), {
        retry: false
      })
      .catch(exhausted);
  }
}

@Module({ providers: [ExhaustedWorkflow] })
class FixtureModule {}

async function open() {
  const path = temporaryDatabase();
  const app = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(path), WorkflowTestingModule.forRoot(), FixtureModule]
  }).compile();

  await app.init();
  onTestFinished(async () => {
    await app.close();
    await removeDatabase(path);
  });

  return app.get(WorkflowControlService);
}

// The engine journals the failure between the step and `exhausted`, so only a real run shows its kind.
test.each([
  ['limit', 'rate_limited'],
  ['full queue', 'transient'],
  ['silence', 'transient'],
  ['crash', 'transient']
] as const)('a step that gives up after a %s reports it as %s', async (failure, kind) => {
  const control = await open();
  const { id } = await control.start(ExhaustedWorkflow, { failure });

  await expect(control.result(id)).resolves.toEqual({
    ok: false,
    kind,
    message: failures[failure].message
  });
});
