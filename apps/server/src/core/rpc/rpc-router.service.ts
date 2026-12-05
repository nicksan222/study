import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import { ExternalContextCreator } from '@nestjs/core/helpers/external-context-creator.js';
import { isContractProcedure } from '@orpc/contract';
import type { AnyContractProcedure } from '@orpc/contract';
import { implement } from '@orpc/nest';
import type { AnyProcedure, AnyRouter } from '@orpc/server';
import { contract, policyOf } from '@study/contracts';

import { ChangeFeedService } from '../database/change-feed.service.ts';
import { contractFeature } from './contract.decorator.ts';

/**
 * Builds the oRPC router from controllers marked with `@Contract`. Each procedure runs behind
 * the guards its controller declares, such as `@RequiresAccount()`.
 */
@Injectable()
export class RpcRouterService implements OnModuleInit {
  private built: Record<string, Record<string, AnyProcedure>> = {};

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly contexts: ExternalContextCreator,
    private readonly feed: ChangeFeedService
  ) {}

  get router(): AnyRouter {
    return this.built;
  }

  onModuleInit(): void {
    for (const wrapper of this.discovery.getControllers({ metadataKey: contractFeature.KEY })) {
      const feature = this.discovery.getMetadataByDecorator(contractFeature, wrapper);

      if (!feature) continue;

      if (Object.hasOwn(this.built, feature))
        throw new Error(`Contract "${feature}" has more than one controller`);

      const instance = wrapper.instance as Record<string, unknown>;
      const procedures: Record<string, AnyProcedure> = {};

      for (const [key, procedure] of Object.entries(contract[feature])) {
        if (!isContractProcedure(procedure)) continue;

        const method = instance[key];

        if (typeof method !== 'function')
          throw new Error(`${wrapper.name} does not implement ${feature}.${key}`);

        const policy = policyOf(procedure);
        const invoke = this.contexts.create(
          instance,
          method as (...args: unknown[]) => unknown,
          key,
          undefined,
          undefined,
          undefined,
          wrapper.id,
          { guards: true, interceptors: true, filters: false },
          'rpc'
        );

        procedures[key] = implement(procedure as AnyContractProcedure).handler(
          async ({ input, signal }) => {
            const output = await invoke(input, { signal });

            if (policy.kind === 'mutation') this.feed.publish(policy.changes);

            return output;
          }
        ) as AnyProcedure;
      }

      this.built[feature] = procedures;
    }
  }
}
