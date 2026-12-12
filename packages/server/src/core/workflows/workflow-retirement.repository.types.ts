import type { WorkflowJournalEntry } from '@nestjs/workflows';

/** What the publication fence reads about one step of one run. */
export interface StepState {
  readonly status: string;
  readonly cancelRequested: boolean;
  readonly terminateRequested: boolean;
  readonly retired: boolean;
  readonly entry: WorkflowJournalEntry | undefined;
}
