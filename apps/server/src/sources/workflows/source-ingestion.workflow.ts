import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';

/** Recorded with the run, so it must be JSON: bigints and dates travel as strings. */
export interface SourceIngestionInput {
  readonly id: string;
}

/**
 * Durable source-ingestion run. Each `ctx.step` result is journaled once; after a restart the
 * run resumes from its first unfinished step.
 */
@Workflow('sources.source-ingestion')
export class SourceIngestionWorkflow {
  async run(ctx: WorkflowContext, input: SourceIngestionInput): Promise<string> {
    return ctx.step('source-ingestion', () => input.id);
  }
}
