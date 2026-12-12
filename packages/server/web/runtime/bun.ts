/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Stands in for Bun's runtime API inside a Web Worker.                               │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Serves the `bun` module and the `Bun` global, so server code keeps its Bun calls.      │
 * │ - Implements the calls an in-memory boot and its reads make: environment, hashing,       │
 * │   deep equality and file URLs.                                                           │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Files, processes, sockets and servers do not exist in a worker; calling one throws.      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

type Bytes = string | ArrayBufferView | ArrayBuffer;

type Hash = { update(value: Uint8Array): unknown; digest(): Uint8Array };

const unavailable =
  (name: string) =>
  (..._values: unknown[]): never => {
    throw new Error(`Bun.${name} is not available in a web worker`);
  };

let createHash: (algorithm: string) => Hash = unavailable('CryptoHasher');

/** Takes the bundled `node:crypto` hash factory, which the build hands to `globals.ts`. */
export function useHashes(factory: typeof createHash): void {
  createHash = factory;
}

/** Bun's synchronous hasher over the bundled `node:crypto` implementation. */
export class CryptoHasher {
  private readonly hash: Hash;

  constructor(algorithm: string) {
    this.hash = createHash(algorithm);
  }

  update(value: Bytes): this {
    this.hash.update(
      typeof value === 'string' || value instanceof ArrayBuffer
        ? Buffer.from(value as string)
        : Buffer.from(value.buffer, value.byteOffset, value.byteLength)
    );

    return this;
  }

  digest(encoding?: BufferEncoding): string | Uint8Array {
    const bytes = Buffer.from(this.hash.digest());

    return encoding ? bytes.toString(encoding) : new Uint8Array(bytes);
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

const implemented: Record<string, unknown> = {
  CryptoHasher,
  deepEquals,
  env: {},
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
