/** Messages between the server and the worker that runs one piece of code. */

export interface SandboxLimits {
  /** Time the code itself may compute; waiting for a host call does not count. */
  readonly computeMs: number;
  readonly memoryBytes: number;
  readonly stackBytes: number;
  /** Characters of captured `console` output. */
  readonly logCharacters: number;
}

export type SandboxCommand =
  | {
      readonly type: 'run';
      readonly code: string;
      /** Dotted names the code may call, such as `study.pages.list`. */
      readonly functions: readonly string[];
      readonly limits: SandboxLimits;
    }
  | { readonly type: 'result'; readonly id: number; readonly json: string }
  | {
      readonly type: 'failure';
      readonly id: number;
      readonly kind: string;
      readonly message: string;
    };

export interface SandboxError {
  readonly name: string;
  readonly message: string;
  /** Lines of the submitted code where it failed. */
  readonly stack: string;
}

export type SandboxEvent =
  | { readonly type: 'ready' }
  | { readonly type: 'call'; readonly id: number; readonly path: string; readonly json: string }
  /** The code can only continue once an outstanding call settles. */
  | { readonly type: 'waiting'; readonly answersReceived: number }
  | { readonly type: 'done'; readonly json: string; readonly logs: string }
  | { readonly type: 'error'; readonly error: SandboxError; readonly logs: string };
