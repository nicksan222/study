import { sha256 as hash } from '@noble/hashes/sha2.js';

type Encoding = 'hex' | 'base64' | 'base64url';

/** An incremental SHA-256 digest that runs the same in every runtime. */
export interface Sha256 {
  update(data: string | Uint8Array): Sha256;
  /** The digest as bytes, or as text in `encoding`. A hasher digests once. */
  digest(): Uint8Array<ArrayBuffer>;
  digest(encoding: Encoding): string;
}

const text = new TextEncoder();

export function sha256(): Sha256 {
  const state = hash.create();

  function digest(): Uint8Array<ArrayBuffer>;

  function digest(encoding: Encoding): string;

  function digest(encoding?: Encoding): Uint8Array<ArrayBuffer> | string {
    const bytes = new Uint8Array(state.digest());

    if (encoding === undefined) return bytes;

    if (encoding === 'hex') return bytes.toHex();

    return bytes.toBase64(
      encoding === 'base64' ? undefined : { alphabet: 'base64url', omitPadding: true }
    );
  }

  const hasher: Sha256 = {
    update(data) {
      state.update(typeof data === 'string' ? text.encode(data) : data);

      return hasher;
    },
    digest
  };

  return hasher;
}
