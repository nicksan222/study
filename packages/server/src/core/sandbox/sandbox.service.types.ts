import type { SandboxProgram } from './sandbox-session.ts';
import type { SandboxLimits } from './sandbox.protocol.ts';

export interface SandboxRun extends SandboxProgram {
  readonly signal: AbortSignal;
  readonly limits?: Partial<SandboxLimits>;
}
