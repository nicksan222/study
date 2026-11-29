/** @file Verifies correlation fences and scrubbing in the caller's SQLite transaction. */

import { executionIdSchema } from '@study/contracts';
import { workflow_executions, workflow_retired_correlations } from '@study/db';
import { transaction } from '@study/server';
import { test } from '@study/testing';

import {
  correlatedExecutions,
  executionInTransaction,
  retireCorrelations,
  scrubRetiredCorrectionInputs,
  scrubRetiredCorrelations
} from '#server/features/workflows/index';

for (const scrub of [scrubRetiredCorrectionInputs, scrubRetiredCorrelations])
  test.server.stable(
    `${scrub.name} removes fenced payloads and retains other executions with the same correlation`,
    async ({ server, expect }) => {
      const correlationId = 'retired-source';
      const selectedId = executionIdSchema.make('correction');
      const retainedId = executionIdSchema.make('ingestion');
      const db = server.store.db.orm;

      const seed = {
        version: 1,
        status: 'completed' as const,
        created_at: 1n,
        updated_at: 1n
      };

      db.insert(workflow_executions)
        .values([
          {
            ...seed,
            execution_id: selectedId,
            workflow_tag: 'source-correction/v1',
            payload: JSON.stringify({
              event: { type: 'SourceCorrectionRequested', correlationId }
            })
          },
          {
            ...seed,
            execution_id: retainedId,
            workflow_tag: 'source-ingestion/v1',
            payload: JSON.stringify({
              event: { type: 'SourceProcessingRequested', correlationId }
            })
          }
        ])
        .run();

      const { fenced, selected, remaining } = await server.run(
        transaction((tx) => {
          const fenced = retireCorrelations(tx, [correlationId], ['SourceCorrectionRequested']);

          scrub(tx, [correlationId]);

          return {
            fenced,
            selected: executionInTransaction(tx, selectedId),
            remaining: correlatedExecutions(tx, correlationId).map(({ id }) => id)
          };
        })
      );

      expect(fenced).toEqual([selectedId]);
      expect(selected).toMatchObject({ status: 'completed', correlationId: null });
      expect(remaining).toEqual([retainedId]);
      expect(db.select().from(workflow_retired_correlations).all()).toEqual([
        { correlation_id: correlationId, event_type: 'SourceCorrectionRequested' }
      ]);
    }
  );
