import { applyDecorators, Controller } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import type { AnySchema, InferSchemaInput, InferSchemaOutput } from '@orpc/contract';

import type { Contract as StudyContract } from '../../api/contract.ts';

export const contractFeature = DiscoveryService.createDecorator<keyof StudyContract>();

/** Marks a controller as the implementation of one feature entry of the root contract. */
export function Contract<K extends keyof StudyContract>(
  feature: K
): (target: abstract new (...args: never[]) => ContractImplementation<K>) => void {
  return applyDecorators(Controller(), contractFeature(feature));
}

/** Per-call context; `signal` aborts when the client goes away, which ends a stream. */
export interface CallOptions {
  readonly signal?: AbortSignal;
}

type Handler<P> = P extends {
  readonly '~orpc': { readonly inputSchema?: infer I; readonly outputSchema?: infer O };
}
  ? (input: Parsed<I>, options: CallOptions) => Encodable<O> | Promise<Encodable<O>>
  : never;

type Parsed<S> = S extends AnySchema ? InferSchemaOutput<S> : unknown;

type Encodable<S> = S extends AnySchema ? InferSchemaInput<S> : unknown;

/** Every procedure of a feature contract, with parsed inputs and encodable outputs. */
export type ContractImplementation<K extends keyof StudyContract> = {
  [P in keyof StudyContract[K]]: Handler<StudyContract[K][P]>;
};

/** The parsed request DTO, after the contract's defaults and transforms have run. */
export type ContractInput<
  K extends keyof StudyContract,
  P extends keyof StudyContract[K]
> = Parameters<ContractImplementation<K>[P]>[0];
