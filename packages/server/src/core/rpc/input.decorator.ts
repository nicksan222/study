import { createParamDecorator } from '@nestjs/common';
import type { ExecutionContext, PipeTransform } from '@nestjs/common';

const input = createParamDecorator((_: unknown, context: ExecutionContext) =>
  context.switchToRpc().getData()
);

/**
 * The parsed contract input of an oRPC handler, run through the given Nest pipes before the
 * handler sees it. A handler that declares a parameter decorator receives only its decorated
 * parameters, so `@Input` is for handlers that take the input alone.
 *
 * Pipes are instances: oRPC handlers live on controllers, which Nest's external context cannot
 * place in a module, so a pipe class would never be resolved and would silently not run.
 */
export const Input = (...pipes: PipeTransform[]): ParameterDecorator => input(...pipes);
