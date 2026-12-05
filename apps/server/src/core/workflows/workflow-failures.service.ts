import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import { NonRetryableStepError, StepFailedError, WorkflowFailedError } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowStepContext, WorkflowStepOptions } from '@nestjs/workflows';

import { errorKindSchema, isRetryable, StudyError } from '../../api/errors.ts';
import type { ErrorKind } from '../../api/errors.ts';
import type { Runner } from './workflow-failures.service.types.ts';

/** Set by `@Workflow()` on every workflow class. */
const workflowMetadata = 'workflows:workflow';

/** A run's domain failure as the engine stores it: the error name is its `ErrorKind`. */
class WorkflowFailure extends Error {
  constructor(kind: ErrorKind, message: string, cause: unknown) {
    super(message, { cause });
    this.name = kind;
  }
}

/** A step's domain failure that retrying cannot fix; the engine journals its kind as the name. */
class StepRefusal extends NonRetryableStepError {
  constructor(error: StudyError) {
    super(error.message, { cause: error });
    this.name = error.kind;
  }
}

/** A step's transient domain failure; retried, and journaled with its kind as the name. */
class StepSetback extends Error {
  constructor(error: StudyError) {
    super(error.message, { cause: error });
    this.name = error.kind;
  }
}

function inStep(error: unknown): unknown {
  if (!(error instanceof StudyError)) return error;

  return isRetryable(error.kind) ? new StepSetback(error) : new StepRefusal(error);
}

/** The kind a run failure carries, directly or from the step or child run that gave up. */
function failureOf(error: unknown): WorkflowFailure | undefined {
  if (error instanceof StudyError) return new WorkflowFailure(error.kind, error.message, error);

  if (error instanceof StepFailedError || error instanceof WorkflowFailedError) {
    const kind = errorKindSchema.safeParse(error.cause?.name).data;

    if (kind && error.cause) return new WorkflowFailure(kind, error.cause.message, error);
  }

  return undefined;
}

/** `ctx` with every step's `StudyError` journaled by kind, and non-retryable kinds not retried. */
function withDomainSteps(ctx: WorkflowContext): WorkflowContext {
  return new Proxy(ctx, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);

      if (key !== 'step') return typeof value === 'function' ? value.bind(target) : value;

      const step = <T, P>(
        name: string,
        fn: (stepContext: WorkflowStepContext<P>) => T | Promise<T>,
        options?: WorkflowStepOptions<T>
      ) =>
        target.step<T, P>(
          name,
          async (stepContext) => {
            try {
              return await fn(stepContext);
            } catch (error) {
              throw inStep(error);
            }
          },
          options
        );

      return step satisfies WorkflowContext['step'];
    }
  });
}

/**
 * The engine stores errors by name and message only. Every workflow's `run()` is wrapped so a
 * `StudyError` keeps its kind as that name: thrown from a step, it is journaled by kind and only
 * retried when its kind is retryable; failing the run, directly or through a step or child run
 * that gave up, it is stored by kind, which execution reads report as the failure kind.
 * A workflow that catches `StepFailedError` reads the kind from `cause.name`.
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
          return await run(withDomainSteps(ctx), input);
        } catch (error) {
          throw failureOf(error) ?? error;
        }
      };
    }
  }
}
