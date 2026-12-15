import { createParamDecorator } from '@nestjs/common';
import type { ExecutionContext, PipeTransform } from '@nestjs/common';

interface CallContext {
  readonly signal?: AbortSignal;
}

const input = createParamDecorator((_: unknown, context: ExecutionContext) =>
  context.switchToRpc().getData()
);

/**
 * The parsed contract input of an oRPC handler, run through the given Nest pipes before the
 * handler sees it. Every handler takes its input through `@Input`, so a request rule beyond the
 * contract schema is always one more pipe here; the `study/input-pipes` lint rule keeps it so.
 *
 * Pipes are instances: oRPC handlers live on controllers, which Nest's external context cannot
 * place in a module, so a pipe class would never be resolved and would silently not run. Pipes
 * therefore hold no services: a rule that needs stored state belongs to the service transaction.
 */
export const Input = (...pipes: PipeTransform[]): ParameterDecorator => input(...pipes);

/** Aborts when the client goes away, which also ends a stream. */
export const Signal = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToRpc().getContext<CallContext>().signal
);
