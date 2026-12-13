import { CryptoHasher as BunHasher } from 'bun';
import { describe, expect, it } from 'vite-plus/test';

import { CryptoHasher } from './bun.ts';

const encoder = new TextEncoder();

function hex(...parts: Uint8Array[]) {
  const hash = new CryptoHasher('sha256');

  for (const part of parts) hash.update(part);

  return hash.digest('hex');
}

describe('Sha256', () => {
  it.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    [
      'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'
    ],
    [
      'abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu',
      'cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1'
    ]
  ])('digests the FIPS 180-4 vector %j', (message, digest) => {
    expect(hex(encoder.encode(message))).toBe(digest);
  });

  it('digests a million repeated bytes fed in uneven updates', () => {
    const chunk = encoder.encode('a'.repeat(999));
    const parts = Array.from({ length: 1001 }, () => chunk).concat(encoder.encode('a'));

    expect(hex(...parts)).toBe('cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
  });

  it('matches Bun for binary inputs around every padding boundary, split anywhere', () => {
    for (let length = 0; length < 300; length++) {
      const bytes = crypto.getRandomValues(new Uint8Array(length));
      const split = Math.floor(Math.random() * (length + 1));

      expect(hex(bytes.subarray(0, split), bytes.subarray(split)), `length ${length}`).toBe(
        new BunHasher('sha256').update(bytes).digest('hex')
      );
    }
  });
});
