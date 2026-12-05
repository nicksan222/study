import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import { ExternalContextCreator } from '@nestjs/core/helpers/external-context-creator.js';
import { isContractProcedure } from '@orpc/contract';
import type { AnyContractProcedure } from '@orpc/contract';
import { implement } from '@orpc/nest';
import { call } from '@orpc/server';
import type { AnyProcedure, AnyRouter } from '@orpc/server';
import { contract, policyOf } from '@study/contracts';
import type { Policy } from '@study/contracts';

import { CONTRACT_KEY } from './contract.decorator.ts';
import { rpcPolicy } from './rpc-changes.interceptor.ts';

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
    private readonly execution: ExternalContextCreator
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
        const callback = method as (...args: unknown[]) => unknown;
        const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(instance), key)!;

        rpcPolicy(policy)(Object.getPrototypeOf(instance), key, descriptor);
        // The oRPC transport owns wire failures; Nest owns guards and interceptors on handlers.
        const invoke = this.execution.create(
          instance,
          callback,
          key,
          undefined,
          undefined,
          undefined,
          wrapper.id,
          {
            guards: true,
            interceptors: true,
            filters: false
          },
          'rpc'
        );
        const implemented = implement(procedure as AnyContractProcedure).handler(
          ({ input, signal }) => invoke(input, { signal })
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
}
