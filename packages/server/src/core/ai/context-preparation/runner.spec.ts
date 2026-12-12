import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { plainBlock } from '../../../sources/support/document.shared.ts';
import { defaultSourcePlanLimits, planSourcePassages } from './planner.ts';
import { acceptSourcePlan, processSourcePassages } from './runner.ts';
import type { DurableSteps } from './runner.ts';

test('replays the accepted plan and completed map and reduce steps on resume', async () => {
  const saved = new Map<string, unknown>();
  const executed: string[] = [];
  const steps: DurableSteps = {
    async step(key, schema, run) {
      if (!saved.has(key)) {
        executed.push(key);
        saved.set(key, await run());
      }

      return schema.parse(saved.get(key));
    }
  };
  const name = 'summary';
  const preflight = async () => {};
  const referenceSchema = z.string();
  const planOptions = {
    referenceSchema,
    selection: { mode: 'complete' } as const,
    limits: { ...defaultSourcePlanLimits, maxPassageChars: 2, maxPieceChars: 2 },
    documents: [
      {
        key: 'lesson',
        name: 'Lesson',
        reference: 'lesson',
        document: {
          blocks: [plainBlock('paragraph', 'AABB', { type: 'authored' })],
          meta: {
            extractor: null,
            extractorVersion: 1,
            provider: null,
            durationMs: null,
            pageCount: null,
            refiners: [],
            waitingFor: [],
            corrected: false,
            omissions: []
          }
        }
      }
    ]
  };
  const run = async () => {
    const accepted = await acceptSourcePlan({
      name,
      referenceSchema,
      plan: async () => planSourcePassages(planOptions),
      preflight,
      limits: { maxResultBytes: 100, maxReductionBytes: 100, maxFanout: 2, maxLevels: 2 },
      steps
    });

    return processSourcePassages({
      name,
      accepted,
      mappedSchema: z.string(),
      preflight,
      map: async (piece) => piece.passages.map(({ text }) => text).join(''),
      reduce: async (values) => values.join(' '),
      steps
    });
  };

  const first = await run();

  expect(first.value).toBe('AA BB');
  await expect(run()).resolves.toEqual(first);
  expect(executed).toEqual([
    'summary/document-processing-v1/plan',
    'summary/document-processing-v1/map/0',
    'summary/document-processing-v1/map/1',
    'summary/document-processing-v1/reduce/0/0'
  ]);
});
