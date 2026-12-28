import { Injectable } from '@nestjs/common';
import type { AnyProcedure } from '@orpc/server';

import { policyOf } from '#api/protocol';
import { RpcRouterService } from '#core/rpc';

import type { FunctionSearch, StudyFunction } from './study-functions.service.types.ts';
import { isOpen } from './support/code-policy.ts';
import { describeFunction } from './support/describe-function.ts';
import type { FunctionDescription } from './support/describe-function.ts';
import { rankFunctions } from './support/rank-functions.ts';

/** Descriptions stop here so that one search cannot fill the model's context. */
const descriptionCharacters = 24_000;

const describedFunctions = 6;

/**
 * Every function of the RPC router that the code policy leaves open. The model finds them by name
 * instead of being given the whole list up front.
 */
@Injectable()
export class StudyFunctions {
  private known?: ReadonlyMap<string, StudyFunction>;

  constructor(private readonly router: RpcRouterService) {}

  all(): ReadonlyMap<string, StudyFunction> {
    return (this.known ??= this.discover());
  }

  /** The functions that match `query` best, or every name when nothing is asked for. */
  search(query: string): FunctionSearch {
    const functions = [...this.all().values()];

    if (query.trim() === '') return { functions: [], more: functions.map(({ path }) => path) };

    const matches = rankFunctions(functions, query);
    const described = withinBudget(matches.slice(0, describedFunctions).map(describeFunction));

    return { functions: described, more: matches.slice(described.length).map(({ path }) => path) };
  }

  private discover(): ReadonlyMap<string, StudyFunction> {
    const router = this.router.build() as Record<string, Record<string, AnyProcedure>>;
    const functions = new Map<string, StudyFunction>();

    for (const [group, procedures] of Object.entries(router))
      for (const [name, procedure] of Object.entries(procedures)) {
        if (!isOpen(group, name, procedure)) continue;

        const path = `study.${group}.${name}`;
        const changesData = policyOf(procedure).kind === 'mutation';

        functions.set(path, { path, changesData, procedure });
      }

    return functions;
  }
}

/** The leading descriptions that fit the budget; the best match is always kept. */
function withinBudget(descriptions: readonly FunctionDescription[]): FunctionDescription[] {
  let characters = 0;

  return descriptions.filter((description, index) => {
    characters += JSON.stringify(description).length;

    return index === 0 || characters <= descriptionCharacters;
  });
}
