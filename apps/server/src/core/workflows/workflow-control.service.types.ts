import type {
  WorkflowClient,
  WorkflowInstanceDetails,
  WorkflowJournalEntry
} from '@nestjs/workflows';

/** The input a `@Workflow()` class's `run` accepts. */
declare const startWorkflow: WorkflowClient['start'];

export type WorkflowInputOf<W> = Parameters<typeof startWorkflow<W>>[1];

export type WorkflowStatusDetails = WorkflowInstanceDetails & { journal: WorkflowJournalEntry[] };
