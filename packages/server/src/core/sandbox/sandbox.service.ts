import { Injectable } from '@nestjs/common';

import { SandboxSession } from './sandbox-session.ts';
import type { SandboxOutcome } from './sandbox-session.ts';
import type { SandboxLimits } from './sandbox.protocol.ts';
import type { SandboxRun } from './sandbox.service.types.ts';

const defaultLimits: SandboxLimits = {
  computeMs: 5_000,
  memoryBytes: 64 * 1024 * 1024,
  stackBytes: 256 * 1024,
  logCharacters: 8_000
};

/** Runs untrusted JavaScript in a worker of its own, which ends with the run. */
@Injectable()
export class SandboxService {
  async run({ signal, limits, ...program }: SandboxRun): Promise<SandboxOutcome> {
    signal.throwIfAborted();

    using session = new SandboxSession(program, { ...defaultLimits, ...limits });
    const cancel = () => session.cancel(signal.reason);

    signal.addEventListener('abort', cancel, { once: true });

    try {
      return await session.finished();
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }
}
