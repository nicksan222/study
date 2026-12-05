import { Injectable } from '@nestjs/common';
import type { CanActivate, OnModuleInit, Type } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryService, ModuleRef } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { isContractProcedure } from '@orpc/contract';
import type { AnyContractProcedure } from '@orpc/contract';
import { call, implement } from '@orpc/server';
import type { AnyProcedure, AnyRouter } from '@orpc/server';
import { contract, policyOf, StudyError } from '@study/contracts';
import type { Policy } from '@study/contracts';

import { ChangeFeedService } from '../database/change-feed.service.ts';
import { CONTRACT_KEY } from './contract.decorator.ts';
import type { CallOptions } from './contract.decorator.ts';

type Handler = (input: unknown, options: CallOptions) => unknown;

export interface RpcEntry {
  readonly path: readonly string[];
  readonly contract: AnyContractProcedure;
  readonly policy: Policy;
  /** Validates the input and output against the contract, as the HTTP route does. */
  invoke(input: unknown): Promise<unknown>;
}

/**
 * Builds the oRPC router from controllers marked with `@Contract`. Each procedure runs behind
 * the guards its controller declares, such as `@RequiresAccount()`.
 */
@Injectable()
export class RpcRouterService implements OnModuleInit {
  private readonly entries = new Map<string, RpcEntry>();
  private built: Record<string, Record<string, AnyProcedure>> = {};

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly modules: ModuleRef,
    private readonly feed: ChangeFeedService
  ) {}

  get router(): AnyRouter {
    return this.built;
  }

  entry(path: readonly string[]): RpcEntry | undefined {
    return this.entries.get(path.join('.'));
  }

  onModuleInit(): void {
    for (const wrapper of this.discovery.getControllers()) {
      const feature = wrapper.metatype
        ? (Reflect.getMetadata(CONTRACT_KEY, wrapper.metatype) as keyof typeof contract | undefined)
        : undefined;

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
        const guards = this.guardsOf(wrapper.metatype as Type, method as Handler);
        const implemented = implement(procedure as AnyContractProcedure).handler(
          async ({ input, signal }) => {
            const args = [input, { signal }] as const;
            const context = new ExecutionContextHost(
              [...args],
              wrapper.metatype as Type,
              method as Handler
            );

            context.setType('rpc');

            for (const guard of guards)
              if (!(await guard.canActivate(context)))
                throw new StudyError('auth', 'This action is not allowed');

            const output = await (method as Handler).call(instance, ...args);

            if (policy.kind === 'mutation') this.feed.publish(policy.changes);

            return output;
          }
        ) as AnyProcedure;
        const path = [feature, key];

        procedures[key] = implemented;
        this.entries.set(path.join('.'), {
          path,
          contract: procedure,
          policy,
          invoke: (input) => call(implemented, input as never)
        });
      }

      this.built[feature] = procedures;
    }
  }

  /** The guards `@UseGuards` declares on the controller and then on the procedure. */
  private guardsOf(controller: Type, method: Handler): CanActivate[] {
    const declared = [
      ...((Reflect.getMetadata(GUARDS_METADATA, controller) as unknown[] | undefined) ?? []),
      ...((Reflect.getMetadata(GUARDS_METADATA, method) as unknown[] | undefined) ?? [])
    ];

    return declared.map((guard) =>
      typeof guard === 'function'
        ? this.modules.get(guard as Type<CanActivate>, { strict: false })
        : (guard as CanActivate)
    );
  }
}
