import { call } from '@orpc/server';

import { decodeOpenApiInput } from '#core/rpc';

import { inputTooLong, outputTooLong, tooManyCalls, unavailableFunction } from '../errors.ts';
import type { StudyFunction } from '../study-functions.service.types.ts';
import { explainFailure } from './explain-failure.ts';
import { toStudyJson } from './study-json.ts';

const maximumCalls = 200;

const inputCharacters = 200_000;

const outputCharacters = 1_000_000;

/** Answers the calls of one piece of code. */
export class CodeRun {
  /** Functions that changed data, in order. */
  readonly changes: string[] = [];
  private calls = 0;

  constructor(
    private readonly functions: ReadonlyMap<string, StudyFunction>,
    private readonly signal: AbortSignal
  ) {}

  async answer(path: string, json: string): Promise<string> {
    const target = this.functionAt(path);

    this.checkLimits(json);

    const input: unknown = json === '' ? undefined : JSON.parse(json);

    const output = toStudyJson(await this.call(target, input));

    if (target.changesData) this.changes.push(path);

    if (output.length > outputCharacters) throw outputTooLong(path);

    return output;
  }

  private functionAt(path: string): StudyFunction {
    const target = this.functions.get(path);

    if (!target) throw unavailableFunction(path);

    return target;
  }

  private checkLimits(json: string) {
    this.calls += 1;

    if (this.calls > maximumCalls) throw tooManyCalls(maximumCalls);

    if (json.length > inputCharacters) throw inputTooLong();
  }

  private async call({ procedure }: StudyFunction, input: unknown): Promise<unknown> {
    const { signal } = this;

    try {
      const decoded = decodeOpenApiInput(procedure['~orpc'].inputSchema, input);

      return await call(procedure, decoded, { signal });
    } catch (error) {
      signal.throwIfAborted();

      throw explainFailure(error);
    }
  }
}
