import { createObserveModule, TracerService } from '@nestjs/observe';
import { Test } from '@nestjs/testing';
import { WorkflowEvents } from '@nestjs/workflows';
import { expect, test } from 'vite-plus/test';

import { WorkflowMetrics } from './workflow-metrics.service.ts';

test('counts workflow lifecycle events by type in Nest Observe', async () => {
  const { ObserveModule } = createObserveModule({ attachTraceIdToLogs: false });
  const module = await Test.createTestingModule({
    imports: [ObserveModule.forRoot({ enabled: false, outgoing: false, serviceId: 'test' })],
    providers: [WorkflowEvents, WorkflowMetrics]
  }).compile();

  try {
    await module.init();
    const workflows = module.get(WorkflowEvents);
    const events = module.get(TracerService).counter<'type'>('study.workflow.events');

    workflows.emit({ type: 'workflow-started', id: 'one', workflow: 'test', version: 1, at: 0 });
    workflows.emit({ type: 'workflow-started', id: 'two', workflow: 'test', version: 1, at: 0 });

    expect(events.getValue({ type: 'workflow-started' })).toBe(2);
  } finally {
    await module.close();
  }
});
