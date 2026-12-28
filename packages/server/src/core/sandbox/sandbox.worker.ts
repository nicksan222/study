/**
 * Worker boundary around untrusted code. The code runs in a QuickJS interpreter compiled to
 * WebAssembly, whose global scope holds the language and nothing of the host: no network, files,
 * timers or modules. Only JSON text crosses between the two. One worker serves one run.
 */

import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';

import { SandboxInterpreter } from './sandbox.interpreter.ts';
import type { SandboxCommand, SandboxEvent } from './sandbox.protocol.ts';

const send = (event: SandboxEvent) => globalThis.postMessage(event);

const quickjs = await newQuickJSWASMModuleFromVariant(
  import('@jitl/quickjs-wasmfile-release-sync')
);

let interpreter: SandboxInterpreter | undefined;

globalThis.addEventListener('message', ({ data }: MessageEvent<SandboxCommand>) => {
  if (data.type !== 'run') return interpreter?.answer(data);

  interpreter = new SandboxInterpreter(quickjs.newContext(), data, send);
  interpreter.start();
});

send({ type: 'ready' });
