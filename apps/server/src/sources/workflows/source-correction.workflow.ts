import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';

/** Recorded with the run, so it must be JSON: bigints and dates travel as strings. */
export interface SourceCorrectionInput {
  readonly id: string;
}

/**
 * Durable source-correction run. Each `ctx.step` result is journaled once; after a restart the
 * run resumes from its first unfinished step.
 */
@Workflow('sources.source-correction')
export class SourceCorrectionWorkflow {
  async run(ctx: WorkflowContext, input: SourceCorrectionInput): Promise<string> {
    return ctx.step('source-correction', () => input.id);
  }
}
