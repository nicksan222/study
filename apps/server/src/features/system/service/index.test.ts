import { searchInputSchema } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Checks search input schema bounds.                                                  │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Checks focused behavior using the file’s test fixtures.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Builds feature behavior through its service, store, RPC, or workflow test layer;         │
 * │ fixtures stay local to these tests.                                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Schema } from 'effect';

test.server.stable(
  'search input rejects out-of-bounds limits and invalid project IDs',
  ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const decode = Schema.decodeUnknownSync(searchInputSchema);

    assert.throws(() => decode({ query: 'a', limit: 101 }));
    assert.throws(() => decode({ query: 'a', limit: 0 }));
    assert.throws(() => decode({ query: 'a', project: 0n }));
    assert.strictEqual(decode({ query: '' }).limit, 30);
  }
);
