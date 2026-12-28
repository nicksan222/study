import { Injectable } from '@nestjs/common';

import { SandboxService } from '#core/sandbox';
import type { SandboxOutcome } from '#core/sandbox';

import type { CodeResult } from './code.service.types.ts';
import { StudyFunctions } from './study-functions.service.ts';
import { CodeRun } from './support/code-run.ts';

const resultCharacters = 20_000;

/** Runs code an agent wrote, with Study's open functions as its only way out. */
@Injectable()
export class CodeService {
  constructor(
    private readonly sandbox: SandboxService,
    private readonly functions: StudyFunctions
  ) {}

  async run(code: string, signal: AbortSignal): Promise<CodeResult> {
    const functions = this.functions.all();
    const run = new CodeRun(functions, signal);
    const outcome = await this.sandbox.run({
      code,
      functions: [...functions.keys()],
      call: (path, json) => run.answer(path, json),
      signal
    });

    return { ...reported(outcome), changes: run.changes };
  }
}

function reported(outcome: SandboxOutcome) {
  const { logs } = outcome;

  if (outcome.status === 'failed') {
    const { name, message, stack } = outcome.error;

    return { status: 'failed', error: `${name}: ${message}\n${stack}`.trimEnd(), logs } as const;
  }

  return {
    status: 'done',
    result: outcome.json.slice(0, resultCharacters),
    truncated: outcome.json.length > resultCharacters,
    logs
  } as const;
}
