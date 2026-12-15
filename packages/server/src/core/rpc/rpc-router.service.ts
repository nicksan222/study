import { Injectable, Optional } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { DiscoveryService } from '@nestjs/core';
import { ExternalContextCreator } from '@nestjs/core/helpers/external-context-creator.js';
import { TracerService } from '@nestjs/observe';
import { isContractProcedure } from '@orpc/contract';
import type { AnyContractProcedure } from '@orpc/contract';
import { implement } from '@orpc/nest';
import type { AnyProcedure, AnyRouter } from '@orpc/server';

import { contract } from '../../api/contract.ts';
import { policyOf } from '../../api/protocol.ts';
import { contractFeature } from './contract.decorator.ts';
import { rpcPolicy } from './rpc-changes.interceptor.ts';

/** Only `@Input` and other custom parameter decorators resolve values on oRPC handlers. */
const rpcParams = { exchangeKeyForValue: () => undefined };

/**
 * Builds the oRPC router from controllers marked with `@Contract`. Each procedure runs behind
 * the guards its controller declares, such as `@RequiresAccount()`, and the pipes of an `@Input()`
 * parameter.
 */
@Injectable()
export class RpcRouterService {
  private router?: AnyRouter;

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly execution: ExternalContextCreator,
    @Optional() private readonly tracer?: TracerService
  ) {}

  build(): AnyRouter {
    if (this.router) return this.router;

    const router: Record<string, Record<string, AnyProcedure>> = {};
    const controllers = this.discovery.getControllers({ metadataKey: contractFeature.KEY });

    for (const wrapper of controllers) {
      const feature = this.discovery.getMetadataByDecorator(contractFeature, wrapper)!;

      if (Object.hasOwn(router, feature))
        throw new Error(`Contract "${feature}" has more than one controller`);

      const instance = wrapper.instance as Record<string, unknown>;
      const procedures: Record<string, AnyProcedure> = {};

      for (const [key, procedure] of Object.entries(contract[feature])) {
        if (!isContractProcedure(procedure)) continue;

        const method = instance[key];

        if (typeof method !== 'function')
          throw new Error(`${wrapper.name} does not implement ${feature}.${key}`);

        const policy = policyOf(procedure);
        const callback = method as (...args: unknown[]) => unknown;
        const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(instance), key)!;

        rpcPolicy(policy)(Object.getPrototypeOf(instance), key, descriptor);
        // The oRPC transport owns wire failures; Nest owns guards and interceptors on handlers.
        const invoke = this.execution.create(
          instance,
          callback,
          key,
          ROUTE_ARGS_METADATA,
          rpcParams,
          undefined,
          wrapper.id,
          {
            guards: true,
            interceptors: true,
            filters: false
          },
          'rpc'
        );

        const operation = `${feature}.${key}`;

        procedures[key] = implement(procedure as AnyContractProcedure).handler(
          ({ input, signal }) => {
            this.tracer?.setOperationId(operation);

            return invoke(input, { signal });
          }
        ) as AnyProcedure;
      }

      router[feature] = procedures;
    }

    return (this.router = router);
  }
}
