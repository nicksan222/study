import type { WorkflowContext } from '@nestjs/workflows';

export type Runner = { run(ctx: WorkflowContext, input: unknown): unknown };
