import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import type { WorkflowContext } from '@nestjs/workflows';
import { StudyError } from '@study/contracts';
import type { ErrorKind } from '@study/contracts';

/** Set by `@Workflow()` on every workflow class. */
const workflowMetadata = 'workflows:workflow';

type Runner = { run(ctx: WorkflowContext, input: unknown): unknown };

/** A run's domain failure as the engine stores it: the error name is its `ErrorKind`. */
class WorkflowFailure extends Error {
  constructor(kind: ErrorKind, cause: StudyError) {
    super(cause.message, { cause });
    this.name = kind;
  }
}

/**
 * The engine stores a failed run's error by name and message only. Every workflow's `run()` is
 * wrapped so a `StudyError` that fails the run keeps its kind as that name, which execution
 * reads report as the failure kind.
 */
@Injectable()
export class WorkflowFailuresService implements OnModuleInit {
  constructor(private readonly discovery: DiscoveryService) {}

  onModuleInit(): void {
    for (const { instance, metatype } of this.discovery.getProviders()) {
      if (!metatype || !instance || !Reflect.hasMetadata(workflowMetadata, metatype)) continue;

      const runner = instance as Runner;
      const run = runner.run.bind(runner);

      runner.run = async (ctx, input) => {
        try {
          return await run(ctx, input);
        } catch (error) {
          throw error instanceof StudyError ? new WorkflowFailure(error.kind, error) : error;
        }
      };
    }
  }
}
