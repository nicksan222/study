/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Stands in for Bun's runtime API inside a Web Worker.                               │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Serves the `bun` module and the `Bun` global, so server code keeps its Bun calls.      │
 * │ - Implements the calls a boot and its reads make: environment, hashing, deep             │
 * │   equality, file URLs and lazy file references.                                          │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Files, processes, sockets and servers do not exist in a worker; calling one throws.      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { sha256 } from '@noble/hashes/sha2.js';

type Bytes = string | ArrayBufferView | ArrayBuffer;

const unavailable =
  (name: string) =>
  (..._values: unknown[]): never => {
    throw new Error(`Bun.${name} is not available in a web worker`);
  };

/** Bun's synchronous hasher, for the algorithm and encodings server code uses. */
export class CryptoHasher {
  private readonly hash = sha256.create();

  constructor(algorithm: string) {
    if (algorithm !== 'sha256') unavailable(`CryptoHasher('${algorithm}')`)();
  }

  update(value: Bytes): this {
    this.hash.update(
      typeof value === 'string'
        ? new TextEncoder().encode(value)
        : ArrayBuffer.isView(value)
          ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
          : new Uint8Array(value)
    );

    return this;
  }

  digest(encoding?: string): string | Uint8Array {
    const bytes = this.hash.digest();

    if (encoding === undefined) return bytes;

    if (encoding === 'hex') return bytes.toHex();

    if (encoding === 'base64url')
      return bytes.toBase64({ alphabet: 'base64url', omitPadding: true });

    return unavailable(`CryptoHasher.digest('${encoding}')`)();
  }
}

function deepEquals(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;

  if (typeof left !== 'object' || typeof right !== 'object' || !left || !right) return false;

  if (Array.isArray(left) !== Array.isArray(right)) return false;

  const leftKeys = Object.keys(left);
  const rightRecord = right as Record<string, unknown>;

  return (
    leftKeys.length === Object.keys(right).length &&
    leftKeys.every((key) => deepEquals((left as Record<string, unknown>)[key], rightRecord[key]))
  );
}

/** A lazy reference, as Bun's is: only reading or writing through it needs a file system. */
function file(path: string | URL): object {
  return new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'then' ? undefined : unavailable(`file(${path}).${String(key)}`)
    }
  );
}

const implemented: Record<string, unknown> = {
  CryptoHasher,
  deepEquals,
  env: {},
  file,
  fileURLToPath: (url: string | URL) => decodeURIComponent(new URL(url).pathname),
  pathToFileURL: (path: string) => new URL(`file://${path}`)
};

/** Unknown members resolve to functions that throw when called, so imports still link. */
export const bun = new Proxy(implemented, {
  get: (members, name) =>
    typeof name !== 'string' || name in members ? members[name as string] : unavailable(name)
});

export const $ = unavailable('$');

export const listen = unavailable('listen');
